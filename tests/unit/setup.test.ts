import { undo } from '@codemirror/commands';
import { EditorState } from '@codemirror/state';
import type { Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { expect, test } from 'vitest';
import { editorExtensions } from '~/editor/setup';

const stateOf = (doc: string) =>
    EditorState.create({ doc, selection: { anchor: doc.length }, extensions: editorExtensions });

const insert = (state: EditorState, text: string, userEvent: string) =>
    state.update(state.replaceSelection(state.toText(text)), { userEvent }).state;

const typeInto = (doc: string, letters: string) =>
    [...letters]
        .reduce((state, letter) => insert(state, letter, 'input.type'), stateOf(doc))
        .doc.toString();

const paste = (doc: string, text: string) => {
    const state = stateOf(doc);
    const filtered = state
        .facet(EditorView.clipboardInputFilter)
        .reduce((result, filter) => filter(result, state), text);

    return insert(state, filtered, 'input.paste').doc.toString();
};

test('yeni belgede ilk harf başlık olur, işaret karakteri olmaz', () => {
    expect(typeInto('', 'D')).toBe('# D');
    expect(typeInto('', '-')).toBe('-');
    expect(paste('', 'metin')).toBe('metin');
});

test('yapıştırılan CRLF tek satır sonu olur', () => {
    expect(paste('', 'a\r\nb')).toBe('a\nb');
    expect(paste('x', 'a\rb\r\n\r\nc')).toBe('xa\nb\n\nc');
});

test('işaret başlatan hiçbir karakter başlık yapmaz', () => {
    for (const letter of ' #->`|*+[0123456789') expect(typeInto('', letter)).toBe(letter);
    for (const letter of 'aŞ"(_😀') expect(typeInto('', letter)).toBe(`# ${letter}`);
});

test('yalnızca belgenin ilk harfi başlık olur', () => {
    expect(typeInto('', 'Dün')).toBe('# Dün');
    expect(typeInto('', '- a')).toBe('- a');
    expect(typeInto('a\n\n', 'b')).toBe('a\n\nb');
});

test('ilk harfi geri alınca belge yine boştur', () => {
    const target = {
        state: insert(stateOf(''), 'D', 'input.type'),
        dispatch: ({ state }: Transaction) => {
            target.state = state;
        },
    };

    expect(target.state.selection.main.head).toBe(3);
    undo(target);
    expect(target.state.doc.length).toBe(0);
});
