import { EditorState } from '@codemirror/state';
import type { ChangeSpec } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { expect, test } from 'vitest';
import { markdownLanguage } from '~/editor/blocks';
import { tables } from '~/editor/table';

const TABLE = '| A |\n| - |\n| x |';

const stateOf = (doc: string, cursor = doc.length) =>
    EditorState.create({
        doc,
        selection: { anchor: cursor },
        extensions: [markdownLanguage, tables],
    });

const renderedTables = (state: EditorState) => {
    const rendered: string[] = [];

    for (const decorations of state.facet(EditorView.decorations)) {
        if (typeof decorations === 'function') continue;

        decorations.between(0, state.doc.length, (from, to) => {
            rendered.push(state.sliceDoc(from, to));
        });
    }

    return rendered;
};

const edit = (state: EditorState, changes: ChangeSpec) => {
    const next = state.update({ changes }).state;

    expect(renderedTables(next)).toEqual(
        renderedTables(stateOf(next.doc.toString(), next.selection.main.head)),
    );

    return renderedTables(next);
};

test('imlecin dokunduğu tablo ham metindir', () => {
    const doc = `a\n\n${TABLE}\n\nb`;

    expect(renderedTables(stateOf(doc))).toEqual([TABLE]);
    expect(renderedTables(stateOf(doc, 3))).toEqual([]);
    expect(renderedTables(stateOf(doc, 3 + TABLE.length))).toEqual([]);
    expect(renderedTables(stateOf(doc, 4 + TABLE.length))).toEqual([TABLE]);
});

test('imleç çıkınca tablo geri gelir', () => {
    const inside = stateOf(`a\n\n${TABLE}\n\nb`, 5);

    expect(renderedTables(inside.update({ selection: { anchor: 0 } }).state)).toEqual([TABLE]);
});

test('liste ve alıntı içindeki tablo ham kalır', () => {
    expect(renderedTables(stateOf('> | A |\n> | - |\n\n- a\n\n  | A |\n  | - |\n\nb'))).toEqual([]);
});

test('üstteki ve alttaki değişiklik tabloları günceller', () => {
    const doc = `a\n\n${TABLE}\n\nb\n\n${TABLE}\n\nc`;
    const state = stateOf(doc);

    expect(edit(state, { from: 0, insert: 'x' })).toEqual([TABLE, TABLE]);
    expect(edit(state, { from: 0, insert: '```\n' })).toEqual([]);
    expect(edit(state, { from: 0, insert: '- ' })).toEqual([TABLE, TABLE]);
    expect(edit(state, { from: 1, to: 2 })).toEqual([TABLE, TABLE]);
    expect(edit(state, { from: 3, to: 3 + TABLE.length })).toEqual([TABLE]);
    expect(edit(state, { from: 9, to: 14 })).toEqual([TABLE]);
    expect(edit(state, { from: 3 + TABLE.length, insert: '\nd' })).toEqual([`${TABLE}\nd`, TABLE]);
    expect(edit(state, { from: 0, to: doc.length - 1 })).toEqual([]);
});

test('üst bilgi kapanınca ve açılınca içindeki tablo da güncellenir', () => {
    const open = `---\n${TABLE}\n\nb`;
    const closed = `---\n${TABLE}\n---\nb`;

    expect(edit(stateOf(open), { from: open.length - 2, insert: '---' })).toEqual([]);
    expect(edit(stateOf(closed), { from: closed.length - 5, to: closed.length - 2 })).toEqual([
        TABLE,
    ]);
});
