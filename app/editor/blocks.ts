import { markdown } from '@codemirror/lang-markdown';
import { yamlFrontmatter } from '@codemirror/lang-yaml';
import { ensureSyntaxTree, LanguageSupport, syntaxTree } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { EditorState } from '@codemirror/state';
import type { Line, Text } from '@codemirror/state';
import type { Input, SyntaxNode } from '@lezer/common';
import { GFM } from '@lezer/markdown';

const LINE_SEPARATOR = '\n';
// a tree cut short hides marks from the editor, which could then delete half of one
const PARSE_BUDGET_MS = 1000;
const FRONTMATTER_OPENING = '---\n';
const FRONTMATTER_CLOSING = /\n---(?:\n|$)/;

const HEADING = /^(?:ATX|Setext)Heading\d$/;
const NOT_TEXT = ['Document', 'Blockquote', 'BulletList', 'OrderedList', 'QuoteMark'];
const LEVELS = ['Blockquote', 'ListItem'];
const KINDS: Record<string, BlockKind> = {
    HorizontalRule: 'rule',
    FencedCode: 'code',
    CodeBlock: 'code',
    Table: 'table',
    Frontmatter: 'frontmatter',
};
export const VERBATIM_KINDS: BlockKind[] = ['code', 'table', 'frontmatter', 'raw'];

export type BlockKind =
    | 'heading'
    | 'paragraph'
    | 'bullet'
    | 'ordered'
    | 'task'
    | 'quote'
    | 'code'
    | 'table'
    | 'rule'
    | 'frontmatter'
    | 'raw';

export interface Span {
    from: number;
    to: number;
}

export interface Block extends Span {
    kind: BlockKind;
    level: number;
    depth: number;
    marks: Span[];
    done: boolean;
}

type BlockText = { doc: Text; node: SyntaxNode; first: Line; last: Line; textFrom: number };
type BlockSource = Pick<Block, 'kind' | 'depth'> & { node: SyntaxNode; mark?: SyntaxNode };

const hasFrontmatter = (input: Input) =>
    input.read(0, FRONTMATTER_OPENING.length) === FRONTMATTER_OPENING &&
    FRONTMATTER_CLOSING.test(input.read(FRONTMATTER_OPENING.length, input.length));

const { parser: frontmatterParser } = yamlFrontmatter({
    content: markdown({ extensions: GFM, codeLanguages: languages }).language,
}).language;

const { language } = markdown({
    codeLanguages: languages,
    extensions: [
        GFM,
        {
            // the front matter grammar swallows the whole document when `---` is never closed
            wrap: (parse, input, fragments, ranges) =>
                hasFrontmatter(input)
                    ? frontmatterParser.startParse(input, fragments, ranges)
                    : parse,
        },
    ],
});

const kindOf = (node: SyntaxNode) =>
    HEADING.test(node.name) ? 'heading' : (KINDS[node.name] ?? 'paragraph');

const isText = (node: SyntaxNode) => !NOT_TEXT.includes(node.name) && kindOf(node) === 'paragraph';

const skipSpace = ({ from, text }: Line, position: number) =>
    position + text.slice(position - from).search(/\S|$/);

const readMarks = ({ doc, node, first, last, textFrom }: BlockText) => {
    const marks = textFrom > first.from ? [{ from: first.from, to: textFrom }] : [];

    if (first === last) return marks;

    const markEnds = new Map<number, number>();

    node.cursor().iterate(({ name, from, to }) => {
        if (name === 'QuoteMark' || name === 'HeaderMark') markEnds.set(doc.lineAt(from).from, to);
    });

    for (let i = first.number + 1; i <= last.number; i++) {
        const line = doc.line(i);
        const lineTextFrom = skipSpace(line, markEnds.get(line.from) ?? line.from);

        if (lineTextFrom > line.from) marks.push({ from: line.from, to: lineTextFrom });
    }

    return marks;
};

export const markdownLanguage = new LanguageSupport(
    language,
    EditorState.lineSeparator.of(LINE_SEPARATOR),
);

export const parsedTree = (state: EditorState, to: number) =>
    ensureSyntaxTree(state, to, PARSE_BUDGET_MS) ?? syntaxTree(state);

// quotes and list items around the node, outermost first
export const levelsAround = (node: SyntaxNode) => {
    const levels: SyntaxNode[] = [];

    for (let parent = node.parent; parent; parent = parent.parent) {
        if (LEVELS.includes(parent.name)) levels.unshift(parent);
    }

    return levels;
};

export const readBlocks = (state: EditorState, range: Span = { from: 0, to: state.doc.length }) => {
    const { doc } = state;
    const rangeStart = doc.lineAt(range.from).from;
    const rangeEnd = doc.lineAt(range.to).to;
    const blocks: Block[] = [];

    const childrenInRange = (parent: SyntaxNode) => {
        const children: SyntaxNode[] = [];
        let node = parent.childAfter(rangeStart - 1);

        // bare quote lines may belong to a block that starts above or reaches below the range
        while (node?.name === 'QuoteMark' && node.prevSibling) node = node.prevSibling;

        for (
            ;
            node && (node.from <= rangeEnd || node.name === 'QuoteMark');
            node = node.nextSibling
        ) {
            children.push(node);
        }

        return children;
    };

    const addBlock = ({ node, depth, mark, ...source }: BlockSource) => {
        const isNestedVerbatim = depth > 0 && VERBATIM_KINDS.includes(source.kind);
        const kind = isNestedVerbatim ? 'raw' : source.kind;
        // the closing front matter line includes its line break
        const end = kind === 'frontmatter' ? node.lastChild!.from : node.to;
        const first = doc.lineAt(node.from);
        const last = end > first.to ? doc.lineAt(end) : first;
        const textFrom = mark ? skipSpace(first, mark.to) : node.from;

        blocks.push({
            kind,
            level: kind === 'heading' ? Number(node.name.at(-1)) : 0,
            depth,
            marks: VERBATIM_KINDS.includes(kind)
                ? []
                : readMarks({ doc, node, first, last, textFrom }),
            done: kind === 'task' && doc.sliceString(mark!.from + 1, mark!.to - 1) !== ' ',
            from: first.from,
            to: last.to,
        });
    };

    const addBareQuoteLine = (mark: SyntaxNode) => {
        const { from, to } = doc.lineAt(mark.from);

        if (mark.nextSibling && mark.nextSibling.from <= to) return;

        const depth = levelsAround(mark).findLastIndex(({ name }) => name === 'Blockquote');
        const previous = blocks.at(-1);

        if (previous?.kind === 'quote' && previous.depth === depth && previous.to + 1 === from) {
            previous.to = to;
            previous.marks.push({ from, to });
        } else {
            addBlock({ node: mark, kind: 'quote', depth, mark });
        }
    };

    const readQuote = (quote: SyntaxNode, depth: number) => {
        for (const node of childrenInRange(quote)) {
            if (isText(node)) addBlock({ node, kind: 'quote', depth });
            else readNode(node, depth + 1);
        }
    };

    const readItem = (item: SyntaxNode, kind: BlockKind, depth: number) => {
        const mark = item.firstChild!;
        const first = mark.nextSibling;
        let own = mark;

        if (!first || first.from > doc.lineAt(mark.to).to) {
            addBlock({ node: mark, kind, depth, mark });
        } else if (isText(first)) {
            own = first;

            if (first.name === 'Task') {
                addBlock({ node: first, kind: 'task', depth, mark: first.firstChild! });
            } else {
                addBlock({ node: first, kind, depth });
            }
        }

        for (const node of childrenInRange(item)) {
            if (node.from > own.from) readNode(node, depth + 1);
        }
    };

    const readList = (list: SyntaxNode, kind: BlockKind, depth: number) => {
        for (const node of childrenInRange(list)) {
            if (node.name === 'ListItem') readItem(node, kind, depth);
            else readNode(node, depth);
        }
    };

    const readNode = (node: SyntaxNode, depth: number) => {
        const mark = node.name.startsWith('ATXHeading') ? node.firstChild! : undefined;

        if (node.name === 'Document') readDocument(node);
        else if (node.name === 'QuoteMark') addBareQuoteLine(node);
        else if (node.name === 'Blockquote') readQuote(node, depth);
        else if (node.name === 'BulletList') readList(node, 'bullet', depth);
        else if (node.name === 'OrderedList') readList(node, 'ordered', depth);
        else addBlock({ node, kind: kindOf(node), depth, mark });
    };

    const readDocument = (document: SyntaxNode) => {
        for (const node of childrenInRange(document)) readNode(node, 0);
    };

    readDocument(parsedTree(state, rangeEnd).topNode);

    return blocks.filter((block) => block.from <= range.to && block.to >= range.from);
};

export const activeBlocks = ({ selection }: Pick<EditorState, 'selection'>, blocks: Block[]) =>
    blocks.filter((block) =>
        selection.ranges.some((range) => range.from <= block.to && range.to >= block.from),
    );
