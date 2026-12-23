import { markdown } from '@codemirror/lang-markdown';
import { yamlFrontmatter } from '@codemirror/lang-yaml';
import { ensureSyntaxTree, LanguageSupport, syntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import type { Line, Text } from '@codemirror/state';
import type { Input, SyntaxNode } from '@lezer/common';
import { GFM } from '@lezer/markdown';

const LINE_SEPARATOR = '\n';
const FRONTMATTER_OPENING = '---\n';
const FRONTMATTER_CLOSING = /\n---(?:\n|$)/;

const HEADING = /^(?:ATX|Setext)Heading\d$/;
const CONTAINERS = ['Document', 'Blockquote', 'BulletList', 'OrderedList'];
const KINDS: Record<string, BlockKind> = {
    HorizontalRule: 'rule',
    FencedCode: 'code',
    CodeBlock: 'code',
    Table: 'table',
    Frontmatter: 'frontmatter',
};
const VERBATIM_KINDS: BlockKind[] = ['code', 'table', 'frontmatter', 'raw'];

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
    content: markdown({ extensions: GFM }).language,
}).language;

const { language } = markdown({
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

const isText = (node: SyntaxNode) =>
    !CONTAINERS.includes(node.name) && kindOf(node) === 'paragraph';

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

export const readBlocks = (state: EditorState) => {
    const { doc } = state;
    const blocks: Block[] = [];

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

    const addBareQuoteLine = (mark: SyntaxNode, depth: number) => {
        const { from, to } = doc.lineAt(mark.from);

        if (mark.nextSibling && mark.nextSibling.from <= to) return;

        const previous = blocks.at(-1);

        if (previous?.kind === 'quote' && previous.depth === depth && previous.to + 1 === from) {
            previous.to = to;
            previous.marks.push({ from, to });
        } else {
            addBlock({ node: mark, kind: 'quote', depth, mark });
        }
    };

    const readQuote = (quote: SyntaxNode, depth: number) => {
        for (let node = quote.firstChild; node; node = node.nextSibling) {
            if (node.name === 'QuoteMark') addBareQuoteLine(node, depth);
            else if (isText(node)) addBlock({ node, kind: 'quote', depth });
            else readNode(node, depth + 1);
        }
    };

    const readItem = (item: SyntaxNode, kind: BlockKind, depth: number) => {
        const mark = item.firstChild!;
        let node = mark.nextSibling;

        if (!node || node.from > doc.lineAt(mark.to).to) {
            addBlock({ node: mark, kind, depth, mark });
        } else if (isText(node)) {
            if (node.name === 'Task') {
                addBlock({ node, kind: 'task', depth, mark: node.firstChild! });
            } else {
                addBlock({ node, kind, depth });
            }

            node = node.nextSibling;
        }

        for (; node; node = node.nextSibling) {
            if (node.name !== 'QuoteMark') readNode(node, depth + 1);
        }
    };

    const readList = (list: SyntaxNode, kind: BlockKind, depth: number) => {
        for (let node = list.firstChild; node; node = node.nextSibling) {
            if (node.name === 'ListItem') readItem(node, kind, depth);
        }
    };

    const readNode = (node: SyntaxNode, depth: number) => {
        const mark = node.name.startsWith('ATXHeading') ? node.firstChild! : undefined;

        if (node.name === 'Document') readDocument(node);
        else if (node.name === 'Blockquote') readQuote(node, depth);
        else if (node.name === 'BulletList') readList(node, 'bullet', depth);
        else if (node.name === 'OrderedList') readList(node, 'ordered', depth);
        else addBlock({ node, kind: kindOf(node), depth, mark });
    };

    const readDocument = (document: SyntaxNode) => {
        for (let node = document.firstChild; node; node = node.nextSibling) readNode(node, 0);
    };

    readDocument((ensureSyntaxTree(state, doc.length) ?? syntaxTree(state)).topNode);

    return blocks;
};

export const activeBlocks = (state: EditorState, blocks: Block[]) =>
    blocks.filter((block) =>
        state.selection.ranges.some((range) => range.from <= block.to && range.to >= block.from),
    );
