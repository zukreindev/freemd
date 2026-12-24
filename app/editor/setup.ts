import { defaultKeymap, history, historyKeymap, isolateHistory } from '@codemirror/commands';
import { indentUnit } from '@codemirror/language';
import { Annotation, EditorState, StateEffect, StateField } from '@codemirror/state';
import type { Extension, Text } from '@codemirror/state';
import { Decoration, EditorView, keymap } from '@codemirror/view';
import { markdownLanguage } from './blocks';
import { inlineMarks, isPointerHeld, links } from './inline';
import { CODE_INDENT, editingKeymap } from './keymap';
import { hangingMarks, MarkWidget } from './marks';
import { readStats } from './stats';
import type { Stats } from './stats';
import { tables } from './table';
import { taskBoxes } from './tasks';

const EDITOR_NAME = 'Belge';
const STATS_INTERVAL_MS = 150;
// a sixth down is the middle of the upper third
const GO_TO_POSITION = 1 / 6;
// covers the padding of the document and the space above any first block
const FIRST_LINE_MARGIN = 72;
// covers the fade at the bottom
const BOTTOM_MARGIN = 44;

const HEADING_MARK = '#';
const ADDED_MARK = { from: 0, insert: `${HEADING_MARK} ` };
const MARK_START = /^[\s\d#>`|*+[-]/;
const HEADING_LOOK = 'fm-line-heading fm-h1';

export interface EditorEvents {
    onChange(id: string, text: string): void;
    onStats(stats: Stats): void;
    onOpenLink(url: string): void;
}

export interface EditorHandle {
    show(id: string, text: string): void;
    forget(id: string): void;
    goTo(pos: number): void;
    focus(): void;
    destroy(): void;
}

type OpenDocument = { state: EditorState; scroll?: StateEffect<unknown> };

const isGivenText = Annotation.define<boolean>();

const withLineFeeds = (text: string) => text.replaceAll(/\r\n?/g, '\n');

const readLook = (line: { class: string; attributes?: Record<string, string> }) => {
    const mark = { kind: 'heading' as const, level: 0, source: HEADING_MARK, rest: HEADING_MARK };

    return Decoration.set([
        Decoration.line(line).range(0),
        Decoration.widget({ widget: new MarkWidget([mark]), side: -1 }).range(0),
    ]);
};

const HINT = readLook({
    class: `${HEADING_LOOK} fm-first fm-last fm-active fm-hint`,
    attributes: { 'data-hint': 'Başlık' },
});
const COMPOSED_LETTER = readLook({ class: HEADING_LOOK });

const isTextStart = (doc: Text) => doc.length > 0 && !MARK_START.test(doc.sliceString(0, 1));

const endComposing = StateEffect.define<null>();

// a composed first letter already looks like a heading, but a mark in front of it would break the
// composition off, so that comes at its end
const isComposingFirst = StateField.define<boolean>({
    create: () => false,
    update: (isComposing, transaction) => {
        if (transaction.effects.some((effect) => effect.is(endComposing))) return false;
        if (!transaction.docChanged) return isComposing;

        return (
            (isComposing || !transaction.startState.doc.length) &&
            transaction.isUserEvent('input.type.compose')
        );
    },
    provide: (field) =>
        EditorView.decorations.compute(['doc', field], (state) => {
            if (!state.doc.length) return HINT;

            return state.field(field) ? COMPOSED_LETTER : Decoration.none;
        }),
});

const headingFirst: Extension = [
    isComposingFirst,
    EditorState.transactionFilter.of((transaction) => {
        const isTyped =
            transaction.isUserEvent('input.type') && !transaction.isUserEvent('input.type.compose');

        return isTyped && !transaction.startState.doc.length && isTextStart(transaction.newDoc)
            ? [transaction, { changes: ADDED_MARK, sequential: true }]
            : transaction;
    }),
    EditorView.domEventHandlers({
        compositionend: (_event, view) => {
            // the editor reads the last letter in a microtask of its own first
            queueMicrotask(() => {
                if (!view.state.field(isComposingFirst)) return;

                view.dispatch({
                    changes: isTextStart(view.state.doc) ? ADDED_MARK : [],
                    effects: endComposing.of(null),
                    // joins the undo step of the composition
                    userEvent: 'input.type.compose',
                });
            });
        },
    }),
];

const cursorMargins = EditorView.scrollMargins.of(({ state }) => {
    // so far from the edge a drag would already scroll
    if (state.field(isPointerHeld)) return null;

    const isInFirstLine = state.selection.main.head <= state.doc.line(1).to;

    return { top: isInFirstLine ? FIRST_LINE_MARGIN : 0, bottom: BOTTOM_MARGIN };
});

const findChange = (before: string, after: string) => {
    const shorter = Math.min(before.length, after.length);
    let start = 0;
    let end = 0;

    while (start < shorter && before[start] === after[start]) start++;
    while (end < shorter - start && before.at(-1 - end) === after.at(-1 - end)) end++;

    return {
        from: start,
        to: before.length - end,
        insert: after.slice(start, after.length - end),
    };
};

export const editorExtensions: Extension = [
    history(),
    keymap.of([...editingKeymap, ...defaultKeymap, ...historyKeymap]),
    indentUnit.of(CODE_INDENT),
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({ 'aria-label': EDITOR_NAME }),
    EditorView.clipboardInputFilter.of(withLineFeeds),
    markdownLanguage,
    hangingMarks,
    inlineMarks,
    tables,
    taskBoxes,
    headingFirst,
    cursorMargins,
];

export const createEditor = (parent: HTMLElement, events: EditorEvents): EditorHandle => {
    const documents = new Map<string, OpenDocument>();
    const view = new EditorView({ parent });
    let shownId = '';
    let statsTimer: number | undefined;

    const scheduleStats = () => {
        statsTimer ??= window.setTimeout(() => {
            statsTimer = undefined;
            events.onStats(readStats(view.state));
        }, STATS_INTERVAL_MS);
    };

    const extensions: Extension = [
        editorExtensions,
        links(events.onOpenLink),
        EditorView.updateListener.of(({ state, transactions, docChanged, selectionSet }) => {
            const isGiven = transactions.some((transaction) => transaction.annotation(isGivenText));

            if (docChanged && !isGiven) events.onChange(shownId, state.doc.toString());
            if (docChanged || selectionSet) scheduleStats();
        }),
    ];

    const createDocument = (doc: string): OpenDocument => ({
        // the selection filter puts the cursor behind the first mark
        state: EditorState.create({ doc, extensions }).update({ selection: { anchor: 0 } }).state,
    });

    const open = (id: string, text: string) => {
        const shown = documents.get(shownId);

        if (shown) Object.assign(shown, { state: view.state, scroll: view.scrollSnapshot() });

        const { state, scroll } = documents.get(id) ?? createDocument(text);

        documents.set(id, { state, scroll });
        shownId = id;
        view.setState(state);

        if (scroll) view.dispatch({ effects: scroll });
        else view.scrollDOM.scrollTop = 0;
    };

    return {
        show: (id, source) => {
            const text = withLineFeeds(source);

            if (id !== shownId || !documents.has(id)) open(id, text);

            const current = view.state.doc.toString();

            if (text !== current) {
                view.dispatch({
                    changes: findChange(current, text),
                    annotations: [isGivenText.of(true), isolateHistory.of('full')],
                });
            }

            scheduleStats();
        },
        forget: (id) => {
            documents.delete(id);
        },
        goTo: (pos) => {
            const { from } = view.state.doc.lineAt(pos);
            const yMargin = view.scrollDOM.clientHeight * GO_TO_POSITION;

            view.dispatch({
                selection: { anchor: from },
                effects: EditorView.scrollIntoView(from, { y: 'start', yMargin }),
                userEvent: 'select',
            });
            view.focus();
        },
        focus: () => view.focus(),
        destroy: () => {
            window.clearTimeout(statsTimer);
            view.destroy();
        },
    };
};
