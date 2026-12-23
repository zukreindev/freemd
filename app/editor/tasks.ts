import { Prec } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { readBlocks } from './blocks';

const toggleTask = (view: EditorView, position: number) => {
    const { state } = view;
    const task = readBlocks(state, { from: position, to: position }).find(
        ({ kind }) => kind === 'task',
    );

    if (!task) return false;

    const { from, to } = task.marks[0]!;
    const at = from + state.sliceDoc(from, to).lastIndexOf(']') - 1;

    view.dispatch({
        changes: { from: at, to: at + 1, insert: task.done ? ' ' : 'x' },
        userEvent: 'input',
    });

    return true;
};

export const taskBoxes: Extension = [
    EditorView.domEventHandlers({
        mousedown: ({ button, target }, view) => {
            const box = (target as Element).closest<HTMLElement>('.fm-task');

            return !!box && button === 0 && toggleTask(view, view.posAtDOM(box));
        },
    }),
    // the default keymap adds a blank line below with this key
    Prec.high(
        keymap.of([
            { key: 'Mod-Enter', run: (view) => toggleTask(view, view.state.selection.main.head) },
        ]),
    ),
];
