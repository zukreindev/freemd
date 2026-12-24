import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import type { Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import type {} from '@vitest/browser-playwright';
import { cdp, userEvent } from 'vitest/browser';
import { markdownLanguage } from '~/editor/blocks';
import { hangingMarks } from '~/editor/marks';
import '~/assets/css/tokens.css';
import '~/assets/css/editor.css';

export const SAMPLE = '# Bir\n\nmetin\n\n- iki\n  - üç\n\n> dört\n> beş\n\n- [ ] altı';

// the page of the app never scrolls, only the editor does
document.documentElement.style.scrollbarWidth = 'none';

const SOURCE_MARK = /^(?:\s|>|#+ |[-*+] (?:\[.\] )?|\d+[.)] )*/;

// eslint-disable-next-line import/no-mutable-exports -- every test opens a new editor
export let view: EditorView;

export const openEditor = (extensions: Extension = []) => {
    view?.destroy();
    view = new EditorView({
        parent: document.body,
        doc: SAMPLE,
        extensions: [
            history(),
            keymap.of([...defaultKeymap, ...historyKeymap]),
            EditorView.lineWrapping,
            markdownLanguage,
            hangingMarks,
            extensions,
        ],
    });
};

export const loadFonts = async () => {
    await Promise.all(
        ['400 17px', '500 17px', '700 17px'].map((font) =>
            document.fonts.load(`${font} "Schibsted Grotesk"`, 'aığ'),
        ),
    );
    await document.fonts.load('400 17px "JetBrains Mono"', 'aığ');
    await document.fonts.ready;
};

export const lineElement = (line: number) => {
    const { from } = view.state.doc.line(line);

    return [...view.contentDOM.querySelectorAll<HTMLElement>('.cm-line')].find(
        (element) => view.posAtDOM(element) === from,
    )!;
};

export const letters = (line: number) => {
    const walker = document.createTreeWalker(lineElement(line), NodeFilter.SHOW_TEXT, (node) =>
        node.parentElement!.closest('.fm-mark')
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_ACCEPT,
    );
    const range = document.createRange();

    range.setStart(walker.nextNode()!, 0);
    while (walker.nextNode());
    range.setEnd(walker.currentNode, walker.currentNode.nodeValue!.length);

    return range;
};

export const text = () => view.state.doc.toString();
export const textRect = (line: number) => letters(line).getBoundingClientRect().toJSON();
export const textLeft = (line: number) => textRect(line).left;
export const lineHeight = (line: number) => lineElement(line).getBoundingClientRect().height;
export const lineText = (line: number) => view.state.doc.line(line).text;
export const cursorPos = () => view.state.selection.main.head;
export const cursorLine = () => view.state.doc.lineAt(cursorPos()).number;

export const wordAtCursor = () => {
    const word = view.state.wordAt(cursorPos());

    return word && view.state.sliceDoc(word.from, word.to);
};

export const setText = (insert: string) =>
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert } });

export const select = (anchor: number, head = anchor) => {
    view.focus();
    view.dispatch({ selection: { anchor, head } });
};

export const placeCursorAtTextStart = (line: number) =>
    select(view.state.doc.line(line).from + SOURCE_MARK.exec(lineText(line))![0].length);
export const placeCursorAtTextEnd = (line: number) => select(view.state.doc.line(line).to);
export const placeCursor = placeCursorAtTextEnd;

export const selectLine = (line: number) => {
    const { from, to } = view.state.doc.line(line);

    select(from, to);
};

// the editor scrolls to the cursor in the next animation frame
export const measured = (editor = view) =>
    new Promise<void>((resolve) => {
        editor.requestMeasure({ read: () => {}, write: () => resolve() });
    });

export const press = (key: string) => userEvent.keyboard(`{${key}}`);

export const click = (selector: string) =>
    userEvent.click(view.contentDOM.querySelector<HTMLElement>(selector)!);

export const clickMark = (line: number) =>
    userEvent.click(lineElement(line).querySelector<HTMLElement>('.fm-mark')!);

export const drag = (from: [number, number], to: [number, number]) =>
    userEvent.pointer([
        { coords: { x: from[0], y: from[1] }, keys: '[MouseLeft>]' },
        { coords: { x: to[0], y: to[1] } },
        { keys: '[/MouseLeft]' },
    ]);

const clipboardText = (type: 'copy' | 'cut') => {
    const event = new ClipboardEvent(type, {
        bubbles: true,
        cancelable: true,
        clipboardData: new DataTransfer(),
    });

    view.contentDOM.dispatchEvent(event);

    return event.clipboardData!.getData('text/plain');
};

export const copiedText = () => clipboardText('copy');
export const cutText = () => clipboardText('cut');

export const rowCenter = ({ top, bottom }: DOMRect) => (top + bottom) / 2;
export const caretLeft = () => view.coordsAtPos(cursorPos(), 1)!.left;

export const compose = async (steps: string[]) => {
    for (const step of steps) {
        await cdp().send('Input.imeSetComposition', {
            text: step,
            selectionStart: step.length,
            selectionEnd: step.length,
        });
    }

    await cdp().send('Input.insertText', { text: steps.at(-1)! });
};
