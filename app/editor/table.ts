import { syntaxTree } from '@codemirror/language';
import { EditorSelection, Prec, RangeSet, StateField } from '@codemirror/state';
import type { EditorState, Extension, Range, Text } from '@codemirror/state';
import { BlockWrapper, Decoration, EditorView, keymap, WidgetType } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import type { SyntaxNode, Tree } from '@lezer/common';
import { parsedTree } from './blocks';
import type { Span } from './blocks';
import { frame, pointerHold, readInline, shownSelection } from './inline';

type Tables = {
    // the ones the selection touches included
    all: DecorationSet;
    readTo: number;
};

type TablesSource = {
    tables: DecorationSet;
    doc: Text;
    tree: Tree;
    from: number;
    isKnown?: (node: SyntaxNode) => boolean;
};

const alignmentOf = (delimiter: string) => {
    if (!delimiter.endsWith(':')) return 'left';

    return delimiter.startsWith(':') ? 'center' : 'right';
};

// empty cells have no node, only the delimiters around them
const readCells = (row: SyntaxNode) => {
    const cells: Span[] = [];
    let cell: Span | undefined;

    for (let node = row.firstChild; node; node = node.nextSibling) {
        if (node.name === 'TableCell') {
            cell = node;
        } else if (node.prevSibling) {
            cells.push(cell ?? { from: node.prevSibling.to, to: node.prevSibling.to });
            cell = undefined;
        }
    }

    if (cell) cells.push(cell);

    return cells;
};

class TableWidget extends WidgetType {
    constructor(
        private readonly source: string,
        private readonly tree: Tree,
    ) {
        super();
    }

    override eq = (other: TableWidget) => other.source === this.source;

    // the handlers below answer clicks
    override ignoreEvent = () => false;

    private fillCell = (cell: HTMLElement, { from, to }: Span, looks: DecorationSet) => {
        cell.dataset.from = `${from}`;
        RangeSet.spans([looks], from, to, {
            point: () => {},
            span: (start, end, active) => {
                const piece = document.createElement('span');
                const url = active.map(({ spec }) => spec.attributes?.['data-url']).find(Boolean);

                piece.className = active.map(({ spec }) => spec.class).join(' ');
                Object.assign(piece.dataset, { from: start, ...(url && { url }) });
                piece.append(this.source.slice(start, end));
                cell.append(piece);
            },
        });
    };

    toDOM = () => {
        const { topNode } = this.tree;
        const { from, to } = topNode.getChild('TableDelimiter')!;
        const alignments = this.source
            .slice(from, to)
            .replaceAll(/^\s*\||\|\s*$/g, '')
            .split('|')
            .map((delimiter) => alignmentOf(delimiter.trim()));
        const looks = Decoration.set(
            readInline({
                tree: this.tree,
                range: topNode,
                isActive: false,
                read: (start, end) => this.source.slice(start, end),
            }),
            true,
        );
        const container = document.createElement('div');
        const table = document.createElement('table');

        const addRow = (section: HTMLElement, row: SyntaxNode, tag: 'th' | 'td') => {
            const cells = readCells(row);
            const element = document.createElement('tr');

            for (const [index, alignment] of alignments.entries()) {
                const cell = document.createElement(tag);

                cell.style.textAlign = alignment;
                this.fillCell(cell, cells[index] ?? { from: row.to, to: row.to }, looks);
                element.append(cell);
            }

            section.append(element);
        };

        addRow(table.createTHead(), topNode.getChild('TableHeader')!, 'th');

        for (const row of topNode.getChildren('TableRow')) {
            addRow(table.tBodies[0] ?? table.createTBody(), row, 'td');
        }

        container.className = 'fm-table';
        container.append(table);

        return container;
    };
}

// front matter puts the markdown document inside another one
const documentOf = ({ topNode }: Tree) =>
    topNode.lastChild?.name === 'Document' ? topNode.lastChild : topNode;

const startOfLineAbove = (doc: Text, position: number) =>
    doc.lineAt(Math.max(0, doc.lineAt(position).from - 1)).from;

const readTables = ({ tables, doc, tree, from, isKnown = () => false }: TablesSource) => {
    const found: Range<Decoration>[] = [];
    let node = documentOf(tree).childAfter(from);

    for (; node && !isKnown(node); node = node.nextSibling) {
        if (node.name !== 'Table') continue;

        const widget = new TableWidget(doc.sliceString(node.from, node.to), node.tree!);

        found.push(
            Decoration.replace({ widget, block: true }).range(
                doc.lineAt(node.from).from,
                doc.lineAt(node.to).to,
            ),
        );
    }

    return {
        isDone: !node,
        tables: tables.update({
            add: found,
            filterFrom: from,
            filterTo: node ? doc.lineAt(node.from).from - 1 : tree.length,
            filter: () => false,
        }),
    };
};

const tableRanges = StateField.define<Tables>({
    create: (state) => {
        const { doc } = state;
        const tree = parsedTree(state, doc.length);
        const { tables } = readTables({ tables: Decoration.none, doc, tree, from: 0 });

        return { all: tables, readTo: tree.length };
    },
    update: (value, { state, startState, changes, docChanged }) => {
        const { doc } = state;
        const tree = syntaxTree(state);

        if (!docChanged && tree.length <= value.readTo) return value;

        let all = value.all.map(changes);
        let readTo = changes.mapPos(value.readTo);

        if (docChanged) {
            const before = documentOf(syntaxTree(startState));
            const growth = doc.length - startState.doc.length;
            let start = doc.length;
            let end = 0;

            changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
                start = Math.min(start, fromB);
                end = Math.max(end, toB);
            });
            end = doc.lineAt(end).to;

            const hasSameTop = !documentOf(tree).parent === !before.parent;
            const read = readTables({
                tables: all,
                doc,
                tree,
                from: hasSameTop ? startOfLineAbove(doc, start) : 0,
                // the parser reuses the blocks a change did not touch, tables below one are known
                isKnown: (node) =>
                    node.from > end && node.tree === before.childAfter(node.from - growth)?.tree,
            });

            all = read.tables;
            if (read.isDone) readTo = tree.length;
        }

        if (tree.length > readTo) {
            const from = startOfLineAbove(doc, readTo);

            all = readTables({ tables: all, doc, tree, from }).tables;
            readTo = tree.length;
        }

        return { all, readTo };
    },
});

const renderedTables = (state: EditorState) =>
    state
        .field(shownSelection)
        .ranges.reduce(
            (tables, { from, to }) =>
                tables.update({ filterFrom: from, filterTo: to, filter: () => false }),
            state.field(tableRanges).all,
        );

const frameSources = (state: EditorState) => {
    const frames: Range<BlockWrapper>[] = [];

    for (const { from, to } of state.field(shownSelection).ranges) {
        state.field(tableRanges).all.between(from, to, (tableFrom, tableTo) => {
            frames.push(...frame({ from: tableFrom, to: tableTo }));
        });
    }

    return BlockWrapper.set(frames, true);
};

const clickTable = (event: MouseEvent, view: EditorView) => {
    const container = (event.target as Element).closest<HTMLElement>('.fm-table');

    if (!container || event.button !== 0) return false;

    const { left, right, top, bottom } = container.firstElementChild!.getBoundingClientRect();
    const { offsetNode, offset } = document.caretPositionFromPoint(
        Math.min(Math.max(event.clientX, left + 1), right - 1),
        Math.min(Math.max(event.clientY, top + 1), bottom - 1),
    )!;
    const isText = offsetNode.nodeType === Node.TEXT_NODE;
    const piece = (
        isText ? offsetNode.parentElement! : (offsetNode as Element)
    ).closest<HTMLElement>('[data-from]')!;
    const line = view.state.doc.lineAt(view.posAtDOM(container));
    const head = line.from + line.text.search(/\S/) + +piece.dataset.from! + (isText ? offset : 0);

    view.focus();
    view.dispatch({
        selection: { anchor: event.shiftKey ? view.state.selection.main.anchor : head, head },
        scrollIntoView: true,
        userEvent: 'select',
    });

    return true;
};

// the editor's own vertical motion skips block widgets
const enterTable =
    (isForward: boolean, isExtending = false) =>
    (view: EditorView) => {
        const { main } = view.state.selection;

        if (!main.empty && !isExtending) return false;

        const { head } = view.moveVertically(main, isForward);
        let edge: number | undefined;

        renderedTables(view.state).between(
            Math.min(main.head, head),
            Math.max(main.head, head),
            (from, to) => {
                edge = isForward ? from : to;

                return isForward ? false : undefined;
            },
        );

        if (edge === undefined) return false;

        const { left } = view.contentDOM.getBoundingClientRect();
        const column = main.goalColumn ?? view.coordsAtPos(main.head, main.assoc || 1)!.left - left;
        const moveTo = (position: number) =>
            view.dispatch({
                // a bare range would lose its goal column here
                selection: EditorSelection.create([
                    EditorSelection.range(isExtending ? main.anchor : position, position, column),
                ]),
                scrollIntoView: true,
                userEvent: 'select',
            });

        // the source has to be on screen before its columns can be measured
        moveTo(edge);

        const { top, bottom } = view.coordsAtPos(edge)!;

        moveTo(view.posAtCoords({ x: left + column, y: (top + bottom) / 2 }, false));

        return true;
    };

export const tables: Extension = [
    pointerHold,
    tableRanges,
    EditorView.decorations.compute([tableRanges, shownSelection], renderedTables),
    EditorView.blockWrappers.compute([tableRanges, shownSelection], frameSources),
    EditorView.domEventHandlers({ mousedown: clickTable }),
    Prec.high(
        keymap.of([
            { key: 'ArrowDown', run: enterTable(true), shift: enterTable(true, true) },
            { key: 'ArrowUp', run: enterTable(false), shift: enterTable(false, true) },
        ]),
    ),
];
