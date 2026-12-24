import { insertNewlineKeepIndent } from '@codemirror/commands';
import { countColumn } from '@codemirror/state';
import type { ChangeSpec, EditorState, Line, StateCommand } from '@codemirror/state';
import type { KeyBinding } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { levelsAround, parsedTree, readBlocks, VERBATIM_KINDS } from './blocks';
import type { Block, BlockKind, Span } from './blocks';

export const CODE_INDENT = '    ';
const TAB_SIZE = 4;
// more space than this after a list mark starts indented code
const MAX_MARK_SPACE = 4;

const LEVEL_KINDS: BlockKind[] = ['bullet', 'ordered', 'task', 'quote'];
const CODE_NODES = ['FencedCode', 'CodeBlock'];
const LITERAL_NODES = ['InlineCode', 'URL'];
const STYLE_MARKS = /^[*_~]*$/;
const LIST_SIGN = /^(?:[-+*]|\d+[.)])\s*(?:\[[ xX]\]\s+)?/;
const HEADING_SIGN = /#+\s*$/;
const TASK_BOX = /\[.\]\s*$/;
const TEXT = /[^\s>]/;

type Edit = {
    changes: ChangeSpec;
    // the cursor lands behind what the changes put at this old position
    cursor: number;
    // marks of the items whose followers have to count on from them
    counted?: number[];
};

type Place = {
    state: EditorState;
    block: Block;
    line: Line;
    head: number;
    textFrom: number;
    // everything in front of the text of the block's first line
    marks: string;
    // keeps a new line inside the quotes and items around the text
    prefix: string;
    // those quotes and items, outermost first
    levels: SyntaxNode[];
};

type Style = { name: 'StrongEmphasis'; mark: '**' } | { name: 'Emphasis'; mark: '*' };

const isItem = ({ name }: SyntaxNode) => name === 'ListItem';
const isOrdered = (item: SyntaxNode) => item.parent!.name === 'OrderedList';
const markOf = (level: SyntaxNode) => level.firstChild!;
const toSpaces = (marks: string) => marks.replaceAll(/[^\s>]/g, ' ');
const hasText = (text: string) => TEXT.test(text);

const siblingOf = (node: SyntaxNode, side: 'prevSibling' | 'nextSibling') => {
    let sibling = node[side];

    while (sibling?.name === 'QuoteMark') sibling = sibling[side];

    return sibling;
};

const itemAbove = (item: SyntaxNode) => {
    const listAbove = siblingOf(item.parent!, 'prevSibling');

    return siblingOf(item, 'prevSibling') ?? listAbove?.getChildren('ListItem').at(-1);
};

const offsetOf = ({ doc }: EditorState, position: number) => position - doc.lineAt(position).from;

const columnOf = ({ doc }: EditorState, position: number) => {
    const { from, text } = doc.lineAt(position);

    return countColumn(text, TAB_SIZE, position - from);
};

const contentColumnOf = (state: EditorState, level: SyntaxNode) => {
    const { to } = markOf(level);
    const text = state.sliceDoc(to, state.doc.lineAt(to).to);
    const column = columnOf(state, to);
    const space = columnOf(state, to + Math.max(0, text.search(/\S/))) - column;
    const limit = isItem(level) ? MAX_MARK_SPACE : 1;

    return column + (space > 0 && space <= limit ? space : 1);
};

const countQuotes = (levels: SyntaxNode[]) => levels.filter((level) => !isItem(level)).length;

// moves everything behind the marks of the quotes around it
const shiftLine = ({ from, text }: Line, quoteCount: number, amount: number) => {
    const marks = new RegExp(`^(?:\\s*>){${quoteCount}}`).exec(text)?.[0] ?? text;
    const start = marks.length;
    const end = start + text.slice(start).search(/\S|$/);
    const column = (index: number) => countColumn(text, TAB_SIZE, index);
    const target = Math.max(column(start), column(end) + amount);
    let kept = end;

    if (end === text.length) return [];

    while (column(kept) > target) kept--;

    return [{ from: from + kept, to: from + end, insert: ' '.repeat(target - column(kept)) }];
};

const linesOf = ({ doc }: EditorState, { from, to }: Span) => {
    const first = doc.lineAt(from).number;
    const { number: last } = doc.lineAt(to);

    return Array.from({ length: last - first + 1 }, (_, index) => doc.line(first + index));
};

const countOn = (state: EditorState, item: SyntaxNode) => {
    const changes: ChangeSpec[] = [];
    const digitsOf = (node: SyntaxNode) => state.sliceDoc(markOf(node).from, markOf(node).to - 1);

    if (!isOrdered(item)) return changes;

    const quoteCount = countQuotes(levelsAround(item));
    let number = Number(digitsOf(item));

    for (let next = siblingOf(item, 'nextSibling'); next; next = siblingOf(next, 'nextSibling')) {
        const { from } = markOf(next);
        const digits = digitsOf(next);
        const insert = `${++number}`;
        const amount = insert.length - digits.length;

        if (Number(digits) === number) continue;

        changes.push({ from, to: from + digits.length, insert });

        // behind a wider number the children would no longer be inside the item
        for (const line of amount ? linesOf(state, next).slice(1) : []) {
            changes.push(shiftLine(line, quoteCount, amount));
        }
    }

    return changes;
};

const toChanges = (
    state: EditorState,
    { changes: spec, counted = [] }: Omit<Edit, 'cursor'>,
    isInsideCounted = false,
) => {
    const changes = state.changes(spec);

    if (!counted.length) return changes;

    const next = state.update({ changes }).state;
    const tree = parsedTree(next, next.doc.length);
    const items = counted.flatMap((position) => {
        const item = levelsAround(tree.resolveInner(changes.mapPos(position, 1), 1)).at(-1)!;
        const inner = item.lastChild!;

        return isInsideCounted && inner.name === 'OrderedList' ? [item, inner.firstChild!] : [item];
    });

    return changes.compose(next.changes(items.map((item) => countOn(next, item))));
};

const readLevels = (state: EditorState, block: Block) => {
    const { from, text } = state.doc.lineAt(block.from);
    const marks = state.sliceDoc(from, block.marks.find((mark) => mark.from === from)?.to ?? from);
    const lastSign = marks.trim() ? marks.trimEnd().length - 1 : text.search(/\S/);
    const node = parsedTree(state, state.doc.length).resolveInner(from + lastSign, 1);
    const count = block.depth + (LEVEL_KINDS.includes(block.kind) ? 1 : 0);

    return { marks, levels: levelsAround(node).slice(0, count) };
};

const readPlace = (state: EditorState): Place | null => {
    const { head } = state.selection.main;
    const line = state.doc.lineAt(head);
    const [block] = readBlocks(state, { from: head, to: head });

    if (!block) return null;

    const { marks, levels } = readLevels(state, block);
    const textFrom = block.marks.find(({ from }) => from === line.from)?.to ?? line.from;
    const levelMarks = marks.replace(HEADING_SIGN, '').replace(TASK_BOX, '');

    return {
        state,
        block,
        line,
        head: Math.max(head, textFrom),
        textFrom,
        marks,
        prefix: levels.length ? toSpaces(levelMarks) : '',
        levels,
    };
};

const signOfNewItem = (state: EditorState, item: SyntaxNode) => {
    const { from } = markOf(item);
    const [sign] = LIST_SIGN.exec(state.sliceDoc(from, state.doc.lineAt(from).to))!;

    return sign.replace(/\[.\]/, '[ ]').replace(/\S$/, '$& ');
};

const gapAbove = ({ doc }: EditorState, line: Line, prefix: string) =>
    line.number > 1 && hasText(doc.line(line.number - 1).text) ? `${prefix.trimEnd()}\n` : '';

const gapBelow = ({ doc }: EditorState, line: Line, prefix: string) =>
    line.number < doc.lines && hasText(doc.line(line.number + 1).text)
        ? [{ from: line.to + 1, insert: `${prefix.trimEnd()}\n` }]
        : [];

const moveItem = (state: EditorState, item: SyntaxNode, column: number) => {
    const quoteCount = countQuotes(levelsAround(item));
    const amount = column - columnOf(state, markOf(item).from);

    return linesOf(state, item).map((line) => shiftLine(line, quoteCount, amount));
};

// without the items around them the lines below could turn into indented code
const unindentBelow = ({ state, line, levels }: Place, keptCount: number) => {
    const start = levels.findIndex((level, index) => index >= keptCount && isItem(level));

    if (start < 0) return [];

    const end = levels.findIndex((level, index) => index > start && !isItem(level));
    const items = levels.slice(start, end < 0 ? undefined : end);
    const quoteCount = countQuotes(levels.slice(0, start));
    const column = start ? contentColumnOf(state, levels[start - 1]!) : 0;

    return linesOf(state, items[0]!)
        .filter(({ number }) => number > line.number)
        .map((below) => {
            const inner = items.findLast(({ to }) => to >= below.from)!;

            return shiftLine(below, quoteCount, column - contentColumnOf(state, inner));
        });
};

// the line becomes a paragraph of its own inside the first levels
const leaveLevels = (place: Place, keptCount: number): Edit => {
    const { state, line, levels, textFrom } = place;
    const { doc } = state;
    const left = levels[keptCount];
    const above = left && isItem(left) && siblingOf(left, 'prevSibling');
    const counted = above && isOrdered(above) ? [markOf(above).from] : [];
    const lineMarks = state.sliceDoc(line.from, textFrom);
    const leftOffset =
        left && isItem(left) ? offsetOf(state, markOf(left).from) : lineMarks.lastIndexOf('>');
    const prefix = keptCount ? lineMarks.slice(0, leftOffset) : '';
    const below = unindentBelow(place, keptCount);

    // the mark of an outer item is on this line and stays
    if (hasText(prefix)) {
        return {
            changes: [{ from: line.from, to: textFrom, insert: prefix }, below],
            cursor: textFrom,
            counted,
        };
    }

    const isQuoteLeft = levels.slice(keptCount).some((level) => !isItem(level));
    const isLeftBehind = (text: string) =>
        !hasText(text) && text.split('>').length > prefix.split('>').length;
    let first = line;

    while (isQuoteLeft && first.number > 1 && isLeftBehind(doc.line(first.number - 1).text)) {
        first = doc.line(first.number - 1);
    }

    const insert = `${gapAbove(state, first, prefix)}${prefix}`;

    return {
        changes: [{ from: first.from, to: textFrom, insert }, gapBelow(state, line, prefix), below],
        cursor: textFrom,
        counted,
    };
};

const leaveOneLevel = (place: Place): Edit => {
    const { state, line, levels, textFrom } = place;
    const own = levels.at(-1)!;
    const parent = levels.at(-2);

    if (!parent || !isItem(parent) || !isItem(own) || markOf(parent).from >= line.from) {
        return leaveLevels(place, levels.length - 1);
    }

    const { from } = markOf(parent);

    return {
        changes: [
            moveItem(state, own, columnOf(state, from)),
            { from: markOf(own).from, to: textFrom, insert: signOfNewItem(state, parent) },
        ],
        cursor: textFrom,
        counted: isOrdered(parent) ? [from] : [],
    };
};

const splitItem = (place: Place, span: Span): Edit => {
    const { state, block, line, marks, levels, textFrom, head } = place;
    const item = levels.at(-1)!;
    const { from } = markOf(item);
    const outer = toSpaces(marks.slice(0, from - block.from));
    const sign = signOfNewItem(state, item);
    const counted = isOrdered(item) ? [from] : [];

    if (head > textFrom || line.from > block.from) {
        return { changes: { ...span, insert: `\n${outer}${sign}` }, cursor: span.to, counted };
    }

    // an empty item right below a text would become a part of that text
    const previous = siblingOf(item, 'prevSibling') ?? siblingOf(item.parent!, 'prevSibling');
    const isBelowText = previous && !['ListItem', 'ListMark'].includes(previous.name);
    const gap = isBelowText ? gapAbove(state, line, outer) : '';
    const insert = `${sign}\n${outer}${state.sliceDoc(from, textFrom)}`;

    return {
        changes: [
            { from: line.from, insert: gap },
            { from, to: textFrom, insert },
        ],
        cursor: textFrom,
        counted,
    };
};

const splitHeading = (place: Place, span: Span, paragraphBreak: string): Edit => {
    const { state, block, line, marks, prefix, levels, textFrom, head } = place;
    const sign = HEADING_SIGN.exec(marks)?.[0];
    const isAtStart = head === textFrom && line.from === block.from;

    if (sign && isAtStart && head < line.to) {
        const insert = levels.length ? `\n${prefix}` : paragraphBreak;

        return { changes: { from: head - sign.length, insert }, cursor: head };
    }

    if (sign || isAtStart) {
        const gap = span.to === line.to ? gapBelow(state, line, prefix) : [];

        return { changes: [{ ...span, insert: paragraphBreak }, gap], cursor: span.to };
    }

    // the underline stays with the text in front of the cursor
    const textTo = state.doc.lineAt(block.to).from - 1;
    const from = Math.min(head, textTo);
    const insert = `${state.sliceDoc(textTo, block.to)}${paragraphBreak}`;

    return {
        changes: [
            { from, insert },
            { from: textTo, to: block.to },
        ],
        cursor: from,
    };
};

const splitBlock = (place: Place, canLeave: boolean): Edit => {
    const { state, block, line, prefix, textFrom, head } = place;
    const isLevel = LEVEL_KINDS.includes(block.kind);

    if (isLevel && canLeave && !state.sliceDoc(textFrom, line.to).trim()) {
        return leaveOneLevel(place);
    }

    const from = textFrom + state.sliceDoc(textFrom, head).trimEnd().length;
    const to = head + state.sliceDoc(head, line.to).search(/\S|$/);

    if (block.kind === 'quote') {
        return { changes: { from, to, insert: `\n${prefix}` }, cursor: to };
    }

    // the start of a later line has its line break already
    const span = { from: from === textFrom && line.from > block.from ? line.from - 1 : from, to };
    const paragraphBreak = `\n${prefix.trimEnd()}\n${prefix}`;

    if (isLevel) return splitItem(place, span);
    if (block.kind === 'heading') return splitHeading(place, span, paragraphBreak);

    return { changes: { ...span, insert: paragraphBreak }, cursor: to };
};

// the first row of a table is a paragraph until the second one is there
const isSource = ({ state, block, textFrom }: Place) =>
    VERBATIM_KINDS.includes(block.kind) ||
    (block.kind === 'paragraph' && state.sliceDoc(textFrom, textFrom + 1) === '|');

const breakLine =
    (readEdit: (place: Place, isSelectionEmpty: boolean) => Edit): StateCommand =>
    (target) => {
        const { state, dispatch } = target;
        const cleared = state.update(state.replaceSelection(''));
        const place = readPlace(cleared.state);

        if (place && isSource(place)) return insertNewlineKeepIndent(target);

        const { head } = cleared.state.selection.main;
        const edit = place
            ? readEdit(place, state.selection.main.empty)
            : { changes: { from: head, insert: '\n' }, cursor: head };
        const changes = toChanges(cleared.state, edit);

        dispatch(
            state.update({
                changes: cleared.changes.compose(changes),
                selection: { anchor: changes.mapPos(edit.cursor, 1) },
                scrollIntoView: true,
                userEvent: 'input',
            }),
        );

        return true;
    };

const breakSoftly = ({ head, prefix }: Place): Edit => ({
    changes: { from: head, insert: `\n${prefix}` },
    cursor: head,
});

const removeMark: StateCommand = ({ state, dispatch }) => {
    const { empty, head } = state.selection.main;
    const line = state.doc.lineAt(head);
    const before = state.sliceDoc(line.from, head);
    const place = readPlace(state);
    const isFirstLine = place?.block.from === line.from;

    if (!empty || !before || (place && VERBATIM_KINDS.includes(place.block.kind))) return false;

    const isBlank = !before.trim();
    // indentation is not a mark, it goes together with the line break
    const isIndent = isBlank && !isFirstLine && line.number > 1;
    const isUnderline = place?.block.kind === 'heading' && !isFirstLine;
    const isAtMark = place && head <= place.textFrom && !(isBlank && !place.levels.length);

    if (!isIndent && (!isAtMark || isUnderline)) return false;

    const edit = isIndent
        ? { changes: { from: line.from - 1, to: head }, cursor: head }
        : leaveLevels(place!, 0);
    const changes = toChanges(state, edit);

    dispatch(
        state.update({
            changes,
            selection: { anchor: changes.mapPos(edit.cursor, 1) },
            scrollIntoView: true,
            userEvent: 'delete.backward',
        }),
    );

    return true;
};

// neighbors in one list move as a group, children move along with their item
const readSelectedItems = (state: EditorState, blocks: Block[]) => {
    const items = new Map<number, SyntaxNode>();
    const groups: SyntaxNode[][] = [];

    for (const block of blocks) {
        const item = readLevels(state, block).levels.findLast(isItem);

        if (item) items.set(item.from, item);
    }

    for (const item of items.values()) {
        const group = groups.at(-1);

        if (levelsAround(item).some(({ from }) => items.has(from))) continue;

        if (group && itemAbove(item)?.from === group.at(-1)!.from) group.push(item);
        else groups.push([item]);
    }

    return groups;
};

const moveItems =
    (isDeeper: boolean): StateCommand =>
    ({ state, dispatch }) => {
        const blocks = readBlocks(state, state.selection.main);
        const groups = readSelectedItems(state, blocks);
        const changes: ChangeSpec[] = [];
        const counted: number[] = [];

        for (const group of groups) {
            const first = group[0]!;
            const beside = isDeeper ? itemAbove(first) : levelsAround(first).at(-1);

            if (!beside || !isItem(beside)) continue;

            const { from } = markOf(beside);
            const mark = markOf(first);
            const column = isDeeper ? contentColumnOf(state, beside) : columnOf(state, from);

            if (from >= state.doc.lineAt(mark.from).from) continue;

            changes.push(group.map((item) => moveItem(state, item, column)));

            if (isDeeper && isOrdered(first) && beside.lastChild!.name !== 'OrderedList') {
                changes.push({ from: mark.from, to: mark.to - 1, insert: '1' });
            }

            if (isOrdered(beside) || isOrdered(first)) counted.push(from);
        }

        if (counted.length || changes.length) {
            dispatch(
                state.update({
                    changes: toChanges(state, { changes, counted }, isDeeper),
                    scrollIntoView: true,
                    userEvent: 'input',
                }),
            );
        }

        return groups.length > 0;
    };

const codeAt = (state: EditorState, { from }: Block) => {
    const { to } = state.doc.lineAt(from);
    let node: SyntaxNode | null = parsedTree(state, to).resolveInner(to, -1);

    while (node && !CODE_NODES.includes(node.name)) node = node.parent;

    return node;
};

const indentCode =
    (isDeeper: boolean): StateCommand =>
    ({ state, dispatch }) => {
        const { main } = state.selection;
        const blocks = readBlocks(state, main);
        const code = blocks.length === 1 && codeAt(state, blocks[0]!);
        const input = { scrollIntoView: true, userEvent: 'input' };

        if (!code) return false;

        if (isDeeper && main.empty) {
            dispatch(state.update(state.replaceSelection(CODE_INDENT), input));

            return true;
        }

        const levels = levelsAround(code);
        const quoteCount = countQuotes(levels);
        // further to the left the line would leave the item around the code
        const minColumn = levels.length ? contentColumnOf(state, levels.at(-1)!) : 0;
        const lines = linesOf(state, main).filter(({ from }) => main.empty || from < main.to);
        const changes = lines.map((line) => {
            const column = countColumn(line.text, TAB_SIZE, line.text.search(TEXT));
            const amount = isDeeper
                ? TAB_SIZE
                : -Math.min(TAB_SIZE, Math.max(0, column - minColumn));

            return shiftLine(line, quoteCount, amount);
        });

        dispatch(state.update({ changes, ...input }));

        return true;
    };

// what is selected of a block's text, without marks and spaces around it
const selectedText = (state: EditorState, { from, to, marks }: Block, selected: Span) => {
    const first = Math.max(from, selected.from);
    const start = marks.find((mark) => mark.from <= first && first < mark.to)?.to ?? first;
    let end = Math.min(to, selected.to);

    for (const mark of marks.toReversed()) {
        if (mark.from <= end && end <= mark.to) end = Math.max(start, mark.from - 1);
    }

    const text = state.sliceDoc(start, end);

    return { from: start + text.search(/\S|$/), to: start + text.trimEnd().length };
};

const isBetweenStars = (state: EditorState, { from, to }: Span, mark: Style['mark']) => {
    const before = /\**$/.exec(state.sliceDoc(state.doc.lineAt(from).from, from))![0].length;
    const after = /^\**/.exec(state.sliceDoc(to, state.doc.lineAt(to).to))![0].length;
    const count = Math.min(before, after);

    return mark === '*' ? count % 2 === 1 : count >= 2;
};

const readStyle = (state: EditorState, { name, mark }: Style, { from, to }: Span) => {
    const styled: SyntaxNode[] = [];
    let isLiteral = false;

    parsedTree(state, to).iterate({
        from,
        to,
        enter: (cursor) => {
            const { name: found, from: start, to: end } = cursor;

            if (found === name) styled.push(cursor.node);

            isLiteral ||= LITERAL_NODES.includes(found) && (start < from || end > to);
        },
    });

    const marks = styled.flatMap(({ firstChild, lastChild }) => [firstChild!, lastChild!]);
    const isAround = (node: SyntaxNode) =>
        STYLE_MARKS.test(state.sliceDoc(from, node.from)) &&
        STYLE_MARKS.test(state.sliceDoc(node.to, to));
    const isStyled = styled.some(isAround);
    // Markdown does not style every text between stars, they still have to go again
    const isStarred = !styled.length && isBetweenStars(state, { from, to }, mark);

    return {
        from,
        to,
        isLiteral,
        isOn: isStyled || isStarred,
        marks: isStarred
            ? [
                  { from: from - mark.length, to: from },
                  { from: to, to: to + mark.length },
              ]
            : marks.map((node) => ({ from: node.from, to: node.to })),
        wrapFrom: Math.min(from, ...styled.map((node) => node.from)),
        wrapTo: Math.max(to, ...styled.map((node) => node.to)),
    };
};

const closingMarkAt = (state: EditorState, position: number) => {
    const node = parsedTree(state, position + 1).resolveInner(position, 1);

    return node.name === 'EmphasisMark' && !node.nextSibling ? node : null;
};

// where the cursor gets to by stepping over the closing mark next to it
const stepOverMark = (state: EditorState, head: number, { name, mark }: Style) => {
    const { length } = mark;
    const own = [head, head - 1]
        .map((position) => closingMarkAt(state, position))
        .find((node) => node?.parent!.name === name);

    for (const sign of ['*', '_']) {
        const isSign = (position: number) =>
            state.sliceDoc(position, position + 1) === sign && closingMarkAt(state, position);
        let start = head;
        let end = head;

        while (isSign(start - 1)) start--;
        while (isSign(end)) end++;

        if (start === end) continue;

        const inner = closingMarkAt(state, start)!.parent!;
        const outer = closingMarkAt(state, end - 1)!.parent!;

        // marks that open together, like `***`, can close in either order, so there only the count
        // of stars on each side matters. all others close in one order
        if (outer.from + end - start !== inner.firstChild!.to) {
            if (!own) continue;

            start = own.from;
            end = own.to;
        }

        const hasStyle = length === 1 ? (end - start) % 2 === 1 : end - start >= length;
        const isOpen = length === 1 ? (end - head) % 2 === 1 : end - head >= length;

        if (hasStyle && isOpen) return head + length;
        if (hasStyle && head - start >= length) return head - length;
    }

    return null;
};

const leaveStyle = (state: EditorState, style: Style) => {
    const { head } = state.selection.main;
    const before = state.sliceDoc(state.doc.lineAt(head).from, head);
    const spaces = before.slice(before.trimEnd().length);
    const textTo = head - spaces.length;
    // a mark behind a space closes nothing, so the space moves to the other side of it
    const { state: closed } = state.update({ changes: { from: textTo, to: head } });
    const target = stepOverMark(closed, textTo, style);

    if (target === null || (spaces && target < textTo)) return null;

    const cursor = target + spaces.length;

    return {
        changes: [
            { from: textTo, to: head },
            { from: cursor, insert: spaces },
        ],
        selection: { anchor: cursor },
    };
};

const toggleStyle =
    (style: Style): StateCommand =>
    ({ state, dispatch }) => {
        const { mark } = style;
        const { main } = state.selection;
        const word = main.empty ? state.wordAt(main.head) : null;
        const blocks = readBlocks(state, main);
        const parts = blocks
            .filter(({ kind }) => !VERBATIM_KINDS.includes(kind))
            .map((block) => readStyle(state, style, selectedText(state, block, word ?? main)))
            .filter(({ from, to, isLiteral }) => !isLiteral && (main.empty || from < to));
        const isOn = parts.length > 0 && parts.every((part) => part.isOn);
        const step = main.empty && parts.length ? leaveStyle(state, style) : null;

        if (step) {
            dispatch(state.update(step, { scrollIntoView: true, userEvent: 'input' }));

            return true;
        }

        if (main.empty && !word && !isOn) {
            if (blocks.length && !parts.length) return true;

            dispatch(
                state.update({
                    changes: { from: main.head, insert: mark.repeat(2) },
                    selection: { anchor: main.head + mark.length },
                    scrollIntoView: true,
                    userEvent: 'input',
                }),
            );

            return true;
        }

        const changes = state.changes(
            parts
                .filter((part) => part.isOn === isOn)
                .map(({ marks, wrapFrom, wrapTo }) => [
                    marks,
                    isOn
                        ? []
                        : [
                              { from: wrapFrom, insert: mark },
                              { from: wrapTo, insert: mark },
                          ],
                ]),
        );
        const isBehindWord = word && main.head > word.from;
        const start = changes.mapPos(main.from, isBehindWord ? -1 : 1);
        const end = main.empty ? start : changes.mapPos(main.to, -1);

        dispatch(
            state.update({
                changes,
                selection:
                    main.head < main.anchor
                        ? { anchor: end, head: start }
                        : { anchor: start, head: end },
                scrollIntoView: true,
                userEvent: 'input',
            }),
        );

        return true;
    };

export const editingKeymap: KeyBinding[] = [
    { key: 'Enter', run: breakLine(splitBlock), shift: breakLine(breakSoftly) },
    { key: 'Backspace', run: removeMark, shift: removeMark },
    { key: 'Mod-Backspace', run: removeMark },
    { key: 'Tab', run: indentCode(true), shift: indentCode(false) },
    { key: 'Tab', run: moveItems(true), shift: moveItems(false) },
    { key: 'Mod-b', run: toggleStyle({ name: 'StrongEmphasis', mark: '**' }) },
    { key: 'Mod-i', run: toggleStyle({ name: 'Emphasis', mark: '*' }) },
];
