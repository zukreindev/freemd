import { syntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState, Prec } from '@codemirror/state';
import type { Extension, Range } from '@codemirror/state';
import { Decoration, EditorView, keymap, ViewPlugin, WidgetType } from '@codemirror/view';
import type { ViewUpdate } from '@codemirror/view';
import { activeBlocks, levelsAround, parsedTree, readBlocks } from './blocks';
import type { Block, Span } from './blocks';

const TASK_BOX =
    '<span class="fm-task"><svg viewBox="0 0 18 18"><rect x="1" y="1" width="16" height="16" rx="5" /><path d="M5 9.3l2.7 2.7L13 6.4" /></svg></span>';

type Sign = {
    kind: 'heading' | 'bullet' | 'ordered' | 'task' | 'quote';
    level: number;
    // shown while the block is active
    source: string;
    // shown while it is not
    rest: string;
};

type BlockLines = { state: EditorState; block: Block; isActive: boolean; range: Span };

class MarkWidget extends WidgetType {
    constructor(private readonly signs: Sign[]) {
        super();
    }

    override eq = (other: MarkWidget) => JSON.stringify(other.signs) === JSON.stringify(this.signs);

    // the editor places the cursor when a mark is clicked
    override ignoreEvent = () => false;

    toDOM = () => {
        const marks = document.createElement('span');

        marks.className = 'fm-marks';
        marks.ariaHidden = 'true';

        for (const { kind, level, source, rest } of this.signs) {
            const mark = document.createElement('span');

            mark.className = `fm-mark fm-mark-${kind}`;
            mark.style.setProperty('--fm-level', `${level}`);

            if (kind === 'task') mark.innerHTML = TASK_BOX;
            else Object.assign(mark.dataset, { source, rest });

            marks.append(mark);
        }

        return marks;
    };
}

const hasText = (state: EditorState, line: number) =>
    line > 0 && line <= state.doc.lines && /\S/.test(state.doc.line(line).text);

const readSigns = (state: EditorState, mark: Span) => {
    const signs: Sign[] = [];
    let quoteCount = 0;

    parsedTree(state, mark.to).iterate({
        ...mark,
        enter: ({ name, from, to, node }) => {
            if (from < mark.from || to > mark.to) return;

            const levels = levelsAround(node);
            const source = state.sliceDoc(from, to);

            if (name === 'HeaderMark') {
                signs.push({ kind: 'heading', level: levels.length, source, rest: source });
            } else if (name === 'TaskMarker') {
                signs.push({ kind: 'task', level: levels.length - 1, source, rest: source });
            } else if (name === 'ListMark' && node.nextSibling?.name !== 'Task') {
                const isBullet = levels.at(-1)!.parent!.name === 'BulletList';

                signs.push({
                    kind: isBullet ? 'bullet' : 'ordered',
                    level: levels.length - 1,
                    source,
                    rest: isBullet ? '•' : source,
                });
            } else if (name === 'QuoteMark') {
                const quote = levels.filter((level) => level.name === 'Blockquote')[quoteCount++]!;

                signs.push({
                    kind: 'quote',
                    level: levels.indexOf(quote),
                    source,
                    rest: quote.from >= mark.from ? '“' : '',
                });
            }
        },
    });

    return signs;
};

const decorateLines = ({ state, block, isActive, range }: BlockLines) => {
    const { doc } = state;
    const { kind, level, depth, marks, done } = block;
    const lines: Range<Decoration>[] = [];

    const first = doc.lineAt(block.from).number;
    const last = doc.lineAt(block.to).number;
    const start = doc.lineAt(Math.max(block.from, range.from)).number;
    const end = doc.lineAt(Math.min(block.to, range.to)).number;

    for (let i = start; i <= end; i++) {
        const { from, to } = doc.line(i);
        const names = [
            `fm-line-${kind}`,
            kind === 'heading' && `fm-h${level}`,
            kind === 'heading' && i > first && marks.at(-1)?.to === to && 'fm-underline',
            isActive && 'fm-active',
            done && 'fm-done',
            i === first && 'fm-first',
            i === first && hasText(state, i - 1) && 'fm-joined-above',
            i === last && 'fm-last',
            i === last && hasText(state, i + 1) && 'fm-joined-below',
        ];

        lines.push(
            Decoration.line({
                class: names.filter(Boolean).join(' '),
                attributes: { style: `--fm-depth: ${depth}` },
            }).range(from),
        );

        // the editor sizes vertical steps by the first unmarked line, a heading makes them too big
        if (kind === 'heading' && !marks.some((mark) => mark.from === from)) {
            lines.push(Decoration.mark({}).range(from, to));
        }
    }

    return lines;
};

const decorate = ({ state, viewport }: EditorView) => {
    const { doc } = state;
    // the block above decides the height of a blank first line
    const range = { from: Math.max(0, viewport.from - 1), to: viewport.to };
    const blocks = readBlocks(state, range);
    const active = activeBlocks(state, blocks);
    const decorations: Range<Decoration>[] = [];

    for (const block of blocks) {
        const below = doc.lineAt(block.to).number + 1;

        decorations.push(
            ...decorateLines({ state, block, isActive: active.includes(block), range }),
        );

        for (const mark of block.marks) {
            if (mark.to < range.from || mark.from > range.to) continue;

            const widget = new MarkWidget(readSigns(state, mark));

            decorations.push(Decoration.replace({ widget }).range(mark.from, mark.to));
        }

        if (below < doc.lines && !hasText(state, below)) {
            decorations.push(Decoration.line({ class: 'fm-gap' }).range(block.to + 1));
        }
    }

    return Decoration.set(decorations, true);
};

const markDecorations = ViewPlugin.define(
    (view) => {
        const plugin = {
            decorations: decorate(view),
            update: (update: ViewUpdate) => {
                if (
                    update.docChanged ||
                    update.viewportChanged ||
                    update.selectionSet ||
                    syntaxTree(update.startState) !== syntaxTree(update.state)
                ) {
                    plugin.decorations = decorate(update.view);
                }
            },
        };

        return plugin;
    },
    { decorations: ({ decorations }) => decorations },
);

const marksAt = (state: EditorState, position: number) =>
    readBlocks(state, { from: position, to: position }).flatMap(({ marks }) => marks);

const skipMark = (state: EditorState, position: number) =>
    marksAt(state, position).find(({ from, to }) => from <= position && position < to)?.to ??
    position;

// a selection of several lines takes the first line's mark along to the clipboard
const markOfSelectedLines = (state: EditorState) => {
    const { from, to } = state.selection.main;

    return to > state.doc.lineAt(from).to
        ? marksAt(state, from).find((mark) => mark.to === from)
        : undefined;
};

const atomicMarks = EditorView.atomicRanges.of(({ state }) =>
    Decoration.set(
        marksAt(state, state.selection.main.head).map(({ from, to }) =>
            Decoration.mark({}).range(from, to),
        ),
    ),
);

const selectionOutsideMarks = EditorState.transactionFilter.of((transaction) => {
    if (!transaction.selection && !transaction.docChanged) return transaction;

    const { state } = transaction;
    const { main } = transaction.newSelection;

    // a triple click selects whole lines, marks included
    if (main.undirectional) return transaction;

    const canMoveAnchor = main.empty || transaction.isUserEvent('select.pointer');
    const anchor = canMoveAnchor ? skipMark(state, main.anchor) : main.anchor;
    const head = skipMark(state, main.head);

    if (anchor === main.anchor && head === main.head) return transaction;

    const range = EditorSelection.range(anchor, head, main.goalColumn, undefined, 1);

    return [transaction, { selection: EditorSelection.create([range]), sequential: true }];
});

const copyMark = EditorView.clipboardOutputFilter.of((text, state) => {
    const mark = markOfSelectedLines(state);

    return mark ? `${state.sliceDoc(mark.from, mark.to)}${text}` : text;
});

const cutMark = EditorState.transactionFilter.of((transaction) => {
    if (!transaction.isUserEvent('delete.cut')) return transaction;

    const mark = markOfSelectedLines(transaction.startState);

    return mark ? [transaction, { changes: mark, sequential: true }] : transaction;
});

const leaveTextStart =
    (move: 'moveByChar' | 'moveByGroup', isExtending = false) =>
    (view: EditorView) => {
        const { main } = view.state.selection;
        const mark = marksAt(view.state, main.head).find(({ to }) => to === main.head);

        if (!mark || (!main.empty && !isExtending)) return false;

        const { head } = view[move](EditorSelection.cursor(mark.from), false);

        view.dispatch({
            selection: { anchor: isExtending ? main.anchor : head, head },
            scrollIntoView: true,
            userEvent: 'select',
        });

        return true;
    };

const joinNextLine = (view: EditorView) => {
    const { doc, selection } = view.state;
    const { empty, head } = selection.main;
    const line = doc.lineAt(head);

    if (!empty || !line.length || head < line.to || head === doc.length) return false;

    const mark = marksAt(view.state, head + 1).find(({ from }) => from === head + 1);

    if (!mark) return false;

    view.dispatch({
        changes: { from: head, to: mark.to },
        scrollIntoView: true,
        userEvent: 'delete.forward',
    });

    return true;
};

const markKeymap = Prec.high(
    keymap.of([
        {
            key: 'ArrowLeft',
            run: leaveTextStart('moveByChar'),
            shift: leaveTextStart('moveByChar', true),
        },
        {
            key: 'Mod-ArrowLeft',
            run: leaveTextStart('moveByGroup'),
            shift: leaveTextStart('moveByGroup', true),
        },
        { key: 'Delete', run: joinNextLine },
        { key: 'Mod-Delete', run: joinNextLine },
    ]),
);

export const hangingMarks: Extension = [
    markDecorations,
    atomicMarks,
    selectionOutsideMarks,
    copyMark,
    cutMark,
    markKeymap,
];
