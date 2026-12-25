import { expect, test } from 'vitest';
import { FILE_COMMANDS, findCommand } from '~/utils/commands';

type Press = Partial<KeyboardEvent> & { key: string };

const press = ({ code = '', ...fields }: Press, isAltGraph = false) =>
    findCommand({
        code,
        ctrlKey: true,
        shiftKey: false,
        altKey: false,
        metaKey: false,
        getModifierState: (name: string) => name === 'AltGraph' && isAltGraph,
        ...fields,
    } as KeyboardEvent);

test('dosya menüsü sırası ve kısayolları', () => {
    expect(FILE_COMMANDS.map(({ label, keys }) => [label, keys])).toEqual([
        ['Yeni', 'Ctrl N'],
        ['Dosya aç', 'Ctrl O'],
        ['Klasör aç', 'Ctrl Shift O'],
        ['Kaydet', 'Ctrl S'],
        ['Farklı kaydet', 'Ctrl Shift S'],
        ['Dışa aktar', 'Ctrl E'],
    ]);
});

test.each([
    [{ key: 'n' }, 'create'],
    [{ key: 'o' }, 'openFile'],
    [{ key: 'O', shiftKey: true }, 'openFolder'],
    [{ key: 's' }, 'save'],
    [{ key: 'S', shiftKey: true }, 'saveAs'],
    [{ key: 'e' }, 'export'],
    [{ key: '\\', code: 'Backslash' }, 'toggleSidebar'],
])('%o kısayolu %s komutudur', (event, command) => {
    expect(press(event)).toBe(command);
});

test('büyük harf kilidi kısayolu değiştirmez', () => {
    expect(press({ key: 'S' })).toBe('save');
    expect(press({ key: 's', shiftKey: true })).toBe('saveAs');
});

test('türkçe Q klavyede ters bölünün yeri ve üstünde yazdığı tuş kenar çubuğunu açar', () => {
    expect(press({ key: ',', code: 'Backslash' })).toBe('toggleSidebar');
    expect(press({ key: '*', code: 'Minus' })).toBe('toggleSidebar');
    // the other asterisks
    expect(press({ key: '*', code: 'NumpadMultiply' })).toBeUndefined();
    expect(press({ key: '*', code: 'Digit8', shiftKey: true })).toBeUndefined();
});

test.each([
    ['AltGr', { key: 's' }, true],
    ['AltGr ile ters bölü', { key: '\\', code: 'Minus' }, true],
    ['Ctrl+Alt', { key: 's', altKey: true }, false],
    ['Ctrl olmadan', { key: 's', ctrlKey: false }, false],
    ['Windows tuşu', { key: 's', metaKey: true }, false],
    ['Shift fazlası', { key: 'N', shiftKey: true }, false],
    ['Shift ile ters bölü', { key: '|', code: 'Backslash', shiftKey: true }, false],
    ['başka harf', { key: 'b' }, false],
])('%s kısayol değildir', (_name, event, isAltGraph) => {
    expect(press(event, isAltGraph)).toBeUndefined();
});
