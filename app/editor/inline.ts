import { syntaxTree } from '@codemirror/language';
import { EditorSelection, Prec, StateEffect, StateField } from '@codemirror/state';
import type { EditorState, Extension, Range, Text } from '@codemirror/state';
import { BlockWrapper, Decoration, EditorView, keymap, ViewPlugin } from '@codemirror/view';
import type { ViewUpdate } from '@codemirror/view';
import type { SyntaxNode, Tree } from '@lezer/common';
import { highlightTree, tagHighlighter, tags } from '@lezer/highlight';
import { activeBlocks, parsedTree, readBlocks } from './blocks';
import type { Block, BlockKind, Span } from './blocks';

const TEXT_KINDS: BlockKind[] = ['heading', 'paragraph', 'bullet', 'ordered', 'task', 'quote'];
const PLAIN_NODES = [
    'Image',
    'LinkReference',
    'HTMLBlock',
    'CommentBlock',
    'ProcessingInstructionBlock',
];
const STYLES: Record<string, Decoration> = {
    StrongEmphasis: Decoration.mark({ class: 'fm-bold' }),
    Emphasis: Decoration.mark({ class: 'fm-italic' }),
    Strikethrough: Decoration.mark({ class: 'fm-strike' }),
    InlineCode: Decoration.mark({ class: 'fm-code' }),
};
const HIDDEN = Decoration.replace({});
const FADED = Decoration.mark({ class: 'fm-faded' });
const FENCE = Decoration.mark({ class: 'fm-fence' });

const CODE_COLORS = tagHighlighter([
    { tag: tags.keyword, class: 'fm-keyword' },
    { tag: tags.string, class: 'fm-string' },
    { tag: tags.comment, class: 'fm-comment' },
]);

const OPENABLE_URL = /^(?:https?:\/\/|mailto:)/i;
const ESCAPED = /\\([!-/:-@[-`{-~])/g;

const FRAME = BlockWrapper.create({ tagName: 'div', attributes: { class: 'fm-frame' }, rank: 60 });
const WASH = BlockWrapper.create({ tagName: 'div', attributes: { class: 'fm-wash' } });
const SCROLL_MARGIN = 20;
// a hand moves this far during a click
const CLICK_DISTANCE = 4;

type InlineSource = {
    tree: Tree;
    range: Span;
    isActive: boolean;
    read: (from: number, to: number) => string;
};

const holdPointer = StateEffect.define<boolean>();

export const isPointerHeld = StateField.define<boolean>({
    create: () => false,
    update: (isHeld, { effects }) =>
        effects.find((effect) => effect.is(holdPointer))?.value ?? isHeld,
});

// marks that appear while the button is down would push the text away from the pointer
export const shownSelection = StateField.define<EditorSelection>({
    create: ({ selection }) => selection,
    update: (shown, transaction) =>
        transaction.isUserEvent('select.pointer') && transaction.state.field(isPointerHeld)
            ? shown
            : transaction.state.selection,
});

export const isOpenableUrl = (url: string) => OPENABLE_URL.test(url);

const linkTo = (url: string) =>
    Decoration.mark({
        class: 'fm-link',
        attributes: isOpenableUrl(url) ? { 'data-url': url } : undefined,
    });

const urlOfDestination = (source: string) =>
    source.replace(/^<(.*)>$/, '$1').replaceAll(ESCAPED, '$1');

const urlOfText = (text: string) => {
    if (/^www\./i.test(text)) return `http://${text}`;

    return text.includes(':') ? text : `mailto:${text}`;
};

export const readInline = ({ tree, range, isActive, read }: InlineSource) => {
    const decorations: Range<Decoration>[] = [];
    const mark = isActive ? FADED : HIDDEN;

    const add = (decoration: Decoration, from: number, to: number) => {
        if (from < to) decorations.push(decoration.range(from, to));
    };

    const addLink = (link: SyntaxNode) => {
        const [opening, closing] = link.getChildren('LinkMark');
        const destination = link.getChildren('URL').at(-1);

        if (!destination || destination.from < closing!.to || opening!.to === closing!.from) return;

        add(mark, opening!.from, opening!.to);
        add(
            linkTo(urlOfDestination(read(destination.from, destination.to))),
            opening!.to,
            closing!.from,
        );
        add(mark, closing!.from, link.to);
    };

    tree.iterate({
        from: range.from,
        to: range.to,
        enter: ({ name, from, to, node }) => {
            if (PLAIN_NODES.includes(name)) return false;

            if (name in STYLES) {
                const [opening, closing] = [node.firstChild!, node.lastChild!];

                add(mark, opening.from, opening.to);
                add(STYLES[name]!, opening.to, closing.from);
                add(mark, closing.from, closing.to);
            } else if (name === 'Link') {
                addLink(node);
            } else if (name === 'URL' && node.parent!.name !== 'Link') {
                add(linkTo(urlOfText(read(from, to))), from, to);
            } else if (name === 'LinkMark' && node.parent!.name === 'Autolink') {
                add(mark, from, to);
            } else if (name === 'HeaderMark' && node.prevSibling) {
                add(mark, from, to);
            }
        },
    });

    return decorations;
};

export const frame = ({ from, to }: Span) => [FRAME.range(from, to), WASH.range(from, to)];

// a plugin may not replace line breaks, and the marks at the line starts are taken
const splitLines = (doc: Text, marks: Span[], { from, to, value }: Range<Decoration>) => {
    const pieces: Range<Decoration>[] = [];

    for (let line = doc.lineAt(from); ; line = doc.line(line.number + 1)) {
        const mark = marks.find((candidate) => candidate.from === line.from);
        const start = Math.max(from, mark?.to ?? line.from);
        const end = Math.min(to, line.to);

        if (start < end) pieces.push(value.range(start, end));
        if (to <= line.to) return pieces;
    }
};

const decorateText = (state: EditorState, { marks }: Block, range: Span, isActive: boolean) =>
    readInline({
        tree: parsedTree(state, range.to),
        range,
        isActive,
        read: (from, to) => state.sliceDoc(from, to),
    }).flatMap((decoration) => splitLines(state.doc, marks, decoration));

const decorateCode = (state: EditorState, range: Span) => {
    const decorations: Range<Decoration>[] = [];

    parsedTree(state, range.to).iterate({
        ...range,
        enter: ({ name, from, node }) => {
            if (name === 'FencedCode' || name === 'CodeBlock') {
                // from the top of the document it would walk through every block above
                highlightTree(
                    node.tree!,
                    CODE_COLORS,
                    (start, end, color) =>
                        decorations.push(
                            Decoration.mark({ class: color }).range(from + start, from + end),
                        ),
                    range.from - from,
                    range.to - from,
                );
            } else if (name === 'CodeMark') {
                decorations.push(FENCE.range(from, state.doc.lineAt(from).to));
            }

            return name !== 'CodeText';
        },
    });

    return decorations;
};

export const decorateInline = (state: EditorState, ranges: readonly Span[]) => {
    const decorations: Range<Decoration>[] = [];
    const frames: Range<BlockWrapper>[] = [];

    for (const range of ranges) {
        const blocks = readBlocks(state, range);
        const active = activeBlocks({ selection: state.field(shownSelection) }, blocks);

        for (const block of blocks) {
            const visible = {
                from: Math.max(block.from, range.from),
                to: Math.min(block.to, range.to),
            };

            if (block.kind === 'code') {
                frames.push(...frame(block));
                decorations.push(...decorateCode(state, visible));
            } else if (TEXT_KINDS.includes(block.kind)) {
                decorations.push(...decorateText(state, block, visible, active.includes(block)));
            }
        }
    }

    return {
        decorations: Decoration.set(decorations, true),
        frames: BlockWrapper.set(frames, true),
    };
};

const inlineDecorations = ViewPlugin.define(
    ({ state, visibleRanges }) => {
        const plugin = {
            ...decorateInline(state, visibleRanges),
            update: (update: ViewUpdate) => {
                if (
                    update.docChanged ||
                    update.viewportChanged ||
                    update.startState.field(shownSelection) !==
                        update.state.field(shownSelection) ||
                    syntaxTree(update.startState) !== syntaxTree(update.state)
                ) {
                    Object.assign(plugin, decorateInline(update.state, update.view.visibleRanges));
                }
            },
        };

        return plugin;
    },
    {
        decorations: ({ decorations }) => decorations,
        provide: (plugin) =>
            EditorView.blockWrappers.of(
                (view) => view.plugin(plugin)?.frames ?? BlockWrapper.set([]),
            ),
    },
);

const washAt = (view: EditorView, position: number) => {
    const { node } = view.domAtPos(position);

    return (node instanceof Element ? node : node.parentElement!).closest('.fm-wash');
};

// the editor scrolls only its own scroller to the cursor
const scrollFrame = EditorView.scrollHandler.of((view, { head, assoc }) => {
    view.requestMeasure({
        read: () => {
            const wash = washAt(view, head);
            const caret = wash && view.coordsAtPos(head, assoc || 1);

            if (!caret) return null;

            const { left, right } = wash.getBoundingClientRect();
            const distance =
                Math.min(0, caret.left - left - SCROLL_MARGIN) +
                Math.max(0, caret.right - right + SCROLL_MARGIN);

            return { wash, distance };
        },
        write: (scroll) => {
            if (scroll) scroll.wash.scrollLeft += scroll.distance;
        },
    });

    return false;
});

// the editor takes every line for a wrapped one and stops at the visible edge
const moveToLineEdge =
    (isForward: boolean, isExtending = false) =>
    (view: EditorView) => {
        const { main } = view.state.selection;

        if (!washAt(view, main.head)) return false;

        const { from, to, text } = view.state.doc.lineAt(main.head);
        const textFrom = from + text.search(/\S|$/);
        const start = main.head === textFrom ? from : textFrom;
        const head = isForward ? to : start;

        view.dispatch({
            selection: { anchor: isExtending ? main.anchor : head, head },
            scrollIntoView: true,
            userEvent: 'select',
        });

        return true;
    };

const onWindow = <Type extends keyof WindowEventMap>(
    types: Type[],
    handle: (view: EditorView, event: WindowEventMap[Type]) => void,
) =>
    ViewPlugin.define((view) => {
        const listener = (event: WindowEventMap[Type]) => handle(view, event);

        for (const type of types) window.addEventListener(type, listener);

        return {
            destroy: () => {
                for (const type of types) window.removeEventListener(type, listener);
            },
        };
    });

export const pointerHold: Extension = [
    isPointerHeld,
    shownSelection,
    EditorView.domEventHandlers({
        mousedown: ({ button }, view) => {
            if (button === 0) view.dispatch({ effects: holdPointer.of(true) });
        },
    }),
    onWindow(['mouseup', 'dragend'], (view) => {
        if (view.state.field(isPointerHeld)) view.dispatch({ effects: holdPointer.of(false) });
    }),
];

// the marks appear after the first click and push the text away from the pointer, so the words
// and lines are counted from where that click has put the cursor
const repeatedClick = EditorView.mouseSelectionStyle.of((view, pressed) => {
    if (pressed.button !== 0 || pressed.shiftKey || pressed.detail < 2) return null;

    let clicked = view.state.selection.main.head;

    const rangeAt = (position: number) =>
        pressed.detail === 2
            ? (view.state.wordAt(position) ?? EditorSelection.cursor(position))
            : view.state.doc.lineAt(position);

    return {
        get: ({ clientX, clientY }) => {
            const distance = Math.hypot(clientX - pressed.clientX, clientY - pressed.clientY);
            const start = rangeAt(clicked);
            const end =
                distance > CLICK_DISTANCE
                    ? rangeAt(view.posAtCoords({ x: clientX, y: clientY }, false))
                    : start;

            return end.from < start.from
                ? EditorSelection.single(start.to, end.from)
                : EditorSelection.single(start.from, end.to);
        },
        update: ({ changes }) => {
            clicked = changes.mapPos(clicked);
        },
    };
});

export const inlineMarks: Extension = [
    pointerHold,
    repeatedClick,
    inlineDecorations,
    scrollFrame,
    Prec.high(
        keymap.of([
            { key: 'End', run: moveToLineEdge(true), shift: moveToLineEdge(true, true) },
            { key: 'Home', run: moveToLineEdge(false), shift: moveToLineEdge(false, true) },
        ]),
    ),
];

const linkAt = ({ ctrlKey, button, target }: MouseEvent) =>
    ctrlKey && button === 0 ? (target as Element).closest<HTMLElement>('.fm-link') : null;

export const links = (onOpen: (url: string) => void): Extension => [
    onWindow(['keydown', 'keyup', 'mousemove'], ({ dom }, { ctrlKey }) => {
        dom.toggleAttribute('data-ctrl', ctrlKey);
    }),
    Prec.high(
        EditorView.domEventHandlers({
            mousedown: (event) => !!linkAt(event),
            click: (event) => {
                const url = linkAt(event)?.dataset.url;

                if (url) onOpen(url);
            },
        }),
    ),
];
