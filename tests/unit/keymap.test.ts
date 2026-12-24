import { undo } from '@codemirror/commands';
import { EditorSelection, EditorState } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import type { EditorView } from '@codemirror/view';
import { expect, test } from 'vitest';
import { editorExtensions } from '~/editor/setup';

const openTarget = (doc: string, anchor: number, head = anchor) => {
    const target = {
        state: EditorState.create({
            doc,
            selection: EditorSelection.single(anchor, head),
            extensions: editorExtensions,
        }),
        dispatch: ({ state }: { state: EditorState }) => {
            target.state = state;
        },
    };

    return target as unknown as EditorView & { state: EditorState };
};

const pressKey = (target: EditorView, name: string) => {
    const isShifted = name.startsWith('Shift-');
    const key = name.replace('Shift-', '');

    return target.state
        .facet(keymap)
        .flat()
        .filter((binding) => binding.key === key)
        .some((binding) => (isShifted ? binding.shift : binding.run)?.(target));
};

const run = (before: string, keys: string, cursor = '|') => {
    const target = openTarget(before.replace(cursor, ''), before.indexOf(cursor));

    for (const key of keys.split(' ')) pressKey(target, key);

    const { doc, selection } = target.state;

    return `${doc.sliceString(0, selection.main.head)}${cursor}${doc.sliceString(selection.main.head)}`;
};

const runSelect = (before: string, key: string, [open, close] = ['[', ']'] as const) => {
    const doc = before.replace(open, '').replace(close, '');
    const target = openTarget(doc, before.indexOf(open), before.indexOf(close) - 1);

    pressKey(target, key);

    const { state } = target;
    const { from, to } = state.selection.main;

    return `${state.sliceDoc(0, from)}${open}${state.sliceDoc(from, to)}${close}${state.sliceDoc(to)}`;
};

test.each([
    ['ab|cd', 'Enter', 'ab\n\n|cd'],
    ['# Baş|', 'Enter', '# Baş\n\n|'],
    ['ab|', 'Shift-Enter', 'ab\n|'],
    ['- a|', 'Enter', '- a\n- |'],
    ['- [x] a|', 'Enter', '- [x] a\n- [ ] |'],
    ['1. a|', 'Enter', '1. a\n2. |'],
    ['- a\n- |', 'Enter', '- a\n\n|'],
    ['> a|', 'Enter', '> a\n> |'],
    ['> a\n> |', 'Enter', '> a\n\n|'],
    ['## |Plan', 'Backspace', '|Plan'],
    ['- [ ] |iş', 'Backspace', '|iş'],
    ['- a\n- b|', 'Tab', '- a\n  - b|'],
    ['- a\n  - b|', 'Shift-Tab', '- a\n- b|'],
    ['```\na|\n```', 'Enter', '```\na\n|\n```'],
])('%j + %s', (before, key, after) => expect(run(before, key)).toBe(after));

test.each([
    ['|', '\n|'],
    ['a\n\n|', 'a\n\n\n|'],
    ['|ab', '\n\n|ab'],
    ['bir |iki', 'bir\n\n|iki'],
    ['ab\n|cd', 'ab\n\n|cd'],
    ['---|', '---\n\n|'],
    ['# |Baş', '\n\n# |Baş'],
    ['# Ba|ş', '# Ba\n\n|ş'],
    ['# Baş|\nmetin', '# Baş\n\n|\n\nmetin'],
    ['Ad|\n===', 'Ad\n===\n\n|'],
    ['A|d\n===', 'A\n===\n\n|d'],
    ['Ad\n===|', 'Ad\n===\n\n|'],
    ['|Ad\n===', '\n\n|Ad\n==='],
    ['> # A|', '> # A\n>\n> |'],
    ['> # |A', '> \n> # |A'],
    ['- # |A', '- \n  # |A'],
])('paragraf ve başlıkta %j Enter ile %j olur', (before, after) =>
    expect(run(before, 'Enter')).toBe(after),
);

test.each([
    ['- a|b', '- a\n- |b'],
    ['- |a', '- \n- |a'],
    ['- [x] |a', '- [ ] \n- [x] |a'],
    ['1. |a\n2. b', '1. \n2. |a\n3. b'],
    ['> |a', '> \n> |a'],
    ['> a\n> |b', '> a\n> \n> |b'],
    ['> a\nb|', '> a\nb\n> |'],
    ['*   a|', '*   a\n*   |'],
    ['1) a|', '1) a\n2) |'],
    ['- a\n  dev|am', '- a\n  dev\n- |am'],
    ['- a\n  |devam', '- a\n- |devam'],
    ['- a\n  - b|\n- c', '- a\n  - b\n  - |\n- c'],
    ['metin\n- |a', 'metin\n\n- \n- |a'],
    ['- a\n  - |b', '- a\n\n  - \n  - |b'],
    ['- \n  - |b', '- \n  - \n  - |b'],
    ['1. a\n- |b', '1. a\n\n- \n- |b'],
    ['> b\n> 1. |a', '> b\n>\n> 1. \n> 2. |a'],
    ['- - a|', '- - a\n  - |'],
    ['> - a|', '> - a\n> - |'],
    ['- > a|', '- > a\n  > |'],
    ['1. > - [x] a|', '1. > - [x] a\n   > - [ ] |'],
    ['- a\n\n  iki|', '- a\n\n  iki\n\n  |'],
])('madde ve alıntıda %j Enter ile %j olur', (before, after) =>
    expect(run(before, 'Enter')).toBe(after),
);

test.each([
    ['1. a|\n2. b\n3. c', '1. a\n2. |\n3. b\n4. c'],
    ['1. a|\n1. b\n1. c', '1. a\n2. |\n3. b\n4. c'],
    ['8. a|\n9. b\n   - c\n\n   d\n10. e', '8. a\n9. |\n10. b\n    - c\n\n    d\n11. e'],
    ['> 9. a|\n> 10. b', '> 9. a\n> 10. |\n> 11. b'],
    ['1. a\n   1. b|\n2. c', '1. a\n   1. b\n   2. |\n2. c'],
    ['1. a\n2. |\n3. b', '1. a\n\n|\n\n2. b'],
    ['1. a\n   1. b\n   2. |\n2. c', '1. a\n   1. b\n2. |\n3. c'],
])('sıralı listede %j Enter ile %j olur', (before, after) =>
    expect(run(before, 'Enter')).toBe(after),
);

test.each([
    ['- a\n  - |', '- a\n- |'],
    ['- |', '|'],
    ['# a\n- |', '# a\n\n|'],
    ['1. a\n   - x\n   - |', '1. a\n   - x\n2. |'],
    ['- [x] a\n  - |', '- [x] a\n- [ ] |'],
    ['- a\n- |\n- b', '- a\n\n|\n\n- b'],
    ['- a\n    - |\n        - b', '- a\n- |\n    - b'],
    ['> - a\n> - |', '> - a\n>\n> |'],
    ['> - a\n>\n> |', '> - a\n\n|'],
    ['> a\n> |\n> b', '> a\n\n|\n\n> b'],
    ['> > a\n> > |', '> > a\n>\n> |'],
    ['- a\n\n  > b\n  > |', '- a\n\n  > b\n\n  |'],
    ['- - |', '- |'],
])('boş %j Enter ile bir düzey çıkar: %j', (before, after) =>
    expect(run(before, 'Enter')).toBe(after),
);

test('boş iç madde her Enter ile bir düzey çıkar', () => {
    expect(run('- a\n  - |', 'Enter Enter')).toBe('- a\n\n|');
});

test.each([
    ['---\nx:\n  - a‸\n---\n\nb', '---\nx:\n  - a\n  ‸\n---\n\nb'],
    ['| a |\n| - |\n| b |‸', '| a |\n| - |\n| b |\n‸'],
    ['metin\n\n| a | b |‸', 'metin\n\n| a | b |\n‸'],
    ['- x\n\n  | a |‸', '- x\n\n  | a |\n  ‸'],
    ['- x\n\n  ```\n  a‸\n  ```', '- x\n\n  ```\n  a\n  ‸\n  ```'],
    ['```\n    a‸b\n```', '```\n    a\n    ‸b\n```'],
])('ham metinde %j Enter ile tek satır sonu koyar', (before, after) => {
    expect(run(before, 'Enter', '‸')).toBe(after);
    expect(run(before, 'Shift-Enter', '‸')).toBe(after);
});

test('Enter önce seçimi siler', () => {
    expect(runSelect('a[b\n\nc]d', 'Enter')).toBe('a\n\n[]d');
    expect(runSelect('- a[b\n- c]d\n- e', 'Enter')).toBe('- a\n- []d\n- e');
    expect(runSelect('- [a]', 'Enter')).toBe('- \n- []');
    expect(runSelect('1. a[b]\n2. c', 'Enter')).toBe('1. a\n2. []\n3. c');
    expect(runSelect('```\na[b]\n```', 'Enter')).toBe('```\na\n[]\n```');
});

test.each([
    ['a|b', 'a\n|b'],
    ['# Baş|', '# Baş\n|'],
    ['- a|', '- a\n  |'],
    ['1. a|b', '1. a\n   |b'],
    ['- [ ] a|', '- [ ] a\n  |'],
    ['> a|', '> a\n> |'],
    ['> - a|', '> - a\n>   |'],
    ['- a\n  b|', '- a\n  b\n  |'],
])('%j Shift+Enter ile bloktan çıkmaz: %j', (before, after) =>
    expect(run(before, 'Shift-Enter')).toBe(after),
);

test.each([
    ['- a\n- |b', '- a\n\n|b'],
    ['- a\n  - |b', '- a\n\n|b'],
    ['> a\n> |b', '> a\n\n|b'],
    ['> - |b', '|b'],
    ['a\n\n- |b', 'a\n\n|b'],
    ['a\n## |b\nc', 'a\n\n|b\n\nc'],
    ['> a\n> |b\n> c', '> a\n\n|b\n\n> c'],
    ['1. a\n2. |b\n3. c', '1. a\n\n|b\n\n3. c'],
    ['- |b\n  devam', '|b\n\ndevam'],
    ['- a\n    - |b\n        - c\n    - d\n- e', '- a\n\n|b\n\n  - c\n  - d\n- e'],
    ['> - |b\n>     - c', '|b\n\n>   - c'],
    ['- a\n\n  |iki\n\n  üç', '- a\n\n|iki\n\nüç'],
    ['- a\n  |devam', '- a|devam'],
    ['- a\n  |', '- a|'],
    ['ab\n|cd', 'ab|cd'],
    ['a\n\n  |b\nc', 'a\n\n|b\nc'],
    ['a|b', '|b'],
    ['# |', '|'],
    ['```\n    |a\n```', '```\n|a\n```'],
])('%j Backspace ile %j olur', (before, after) => expect(run(before, 'Backspace')).toBe(after));

test('Backspace tek geri alma adımıdır', () => {
    const target = openTarget('- a\n    - b\n    - c', 10);

    pressKey(target, 'Backspace');
    expect(target.state.doc.toString()).toBe('- a\n\nb\n\n  - c');
    undo(target);
    expect(target.state.doc.toString()).toBe('- a\n    - b\n    - c');
});

test.each([
    ['1. a\n- b|', 'Tab', '1. a\n   - b|'],
    ['- [ ] a\n- [ ] b|', 'Tab', '- [ ] a\n  - [ ] b|'],
    ['- a\n- b|\n  - c\n\n  d\n- e', 'Tab', '- a\n  - b|\n    - c\n\n    d\n- e'],
    ['> - a\n> - b|\n>   - c', 'Tab', '> - a\n>   - b|\n>     - c'],
    ['- a\n- b|\n  > c', 'Tab', '- a\n  - b|\n    > c'],
    ['   - a\n- b|\n  > c', 'Tab', '   - a\n     - b|\n       > c'],
    ['- a|\n- b', 'Tab', '- a|\n- b'],
    ['- a\n  - b|', 'Tab', '- a\n  - b|'],
    ['- a\n\t- x\n\t- y|\n\t\t- z', 'Tab', '- a\n\t- x\n\t  - y|\n\t\t  - z'],
    ['- a\n\t- x\n\t\t- y|', 'Shift-Tab', '- a\n\t- x\n\t- y|'],
    ['- a\n    - b|\n        - c', 'Shift-Tab', '- a\n- b|\n    - c'],
    ['- a|', 'Shift-Tab', '- a|'],
    ['> - a|', 'Shift-Tab', '> - a|'],
    ['1. a\n2. b|\n3. c', 'Tab', '1. a\n   1. b|\n2. c'],
    ['1. a\n   1. x\n2. b|', 'Tab', '1. a\n   1. x\n   2. b|'],
    ['1. a\n   1. b|\n2. c', 'Shift-Tab', '1. a\n2. b|\n3. c'],
    ['```\na|\n```', 'Tab', '```\na    |\n```'],
    ['- x\n\n  ```\n  a|\n  ```', 'Tab', '- x\n\n  ```\n  a    |\n  ```'],
])('%j + %s', (before, key, after) => expect(run(before, key)).toBe(after));

test.each([
    ['```\n    a|\n```', 'Shift-Tab', '```\na|\n```'],
    ['```\n  a|\n```', 'Shift-Tab', '```\na|\n```'],
    ['```\n      a|\n```', 'Shift-Tab', '```\n  a|\n```'],
    ['```\n\ta|\n```', 'Shift-Tab', '```\na|\n```'],
    ['```\na|\n```', 'Shift-Tab', '```\na|\n```'],
    ['```|\na\n```', 'Shift-Tab', '```|\na\n```'],
    ['    a\n      b|', 'Shift-Tab', '    a\n  b|'],
    ['- x\n\n  ```\n      a|\n  ```', 'Shift-Tab', '- x\n\n  ```\n  a|\n  ```'],
    ['- x\n\n  ```\n  a|\n  ```', 'Shift-Tab', '- x\n\n  ```\n  a|\n  ```'],
    ['- x\n  - ```\n        a|\n    ```', 'Shift-Tab', '- x\n  - ```\n    a|\n    ```'],
    ['- x\n- ```\n  a|\n  ```', 'Tab', '- x\n- ```\n  a    |\n  ```'],
    ['> ```\n>     a|\n> ```', 'Shift-Tab', '> ```\n> a|\n> ```'],
])('kodda %j + %s', (before, key, after) => {
    const target = openTarget(before.replace('|', ''), before.indexOf('|'));

    expect(pressKey(target, key)).toBe(true);
    expect(run(before, key)).toBe(after);
});

test('kodda seçili satırların hepsi kayar', () => {
    expect(runSelect('```\n    [a\n\n      b\n]c\n```', 'Shift-Tab')).toBe(
        '```\n[a\n\n  b\n]c\n```',
    );
    expect(runSelect('```\n[a\n  b]\n```', 'Tab')).toBe('```\n    [a\n      b]\n```');
    expect(runSelect('> ```\n> [a\n> b]\n> ```', 'Tab')).toBe('> ```\n>     [a\n>     b]\n> ```');
});

test('Tab ve Shift+Tab birbirini geri alır', () => {
    const before = '- a\n1. b|\n   - c\n\n     d';

    expect(run(before, 'Tab Shift-Tab')).toBe(before);
});

test('seçili maddelerin hepsi taşınır', () => {
    expect(runSelect('- a\n- [b\n  - c\n- d]\n- e', 'Tab')).toBe(
        '- a\n  - [b\n    - c\n  - d]\n- e',
    );
    expect(runSelect('- a\n  - [b\n    - c\n  - d]', 'Shift-Tab')).toBe('- a\n- [b\n  - c\n- d]');
    expect(runSelect('- a\n  - [b\n- c]', 'Tab')).toBe('- a\n  - [b\n  - c]');
});

test('Tab liste ve kod dışında ele alınmaz', () => {
    for (const doc of ['metin', '# a', '> a', '| a |\n| - |', '---\nx: 1\n---\n\na', '']) {
        const target = openTarget(doc, Math.min(3, doc.length));

        expect(pressKey(target, 'Tab')).toBe(false);
        expect(pressKey(target, 'Shift-Tab')).toBe(false);
        expect(target.state.doc.toString()).toBe(doc);
    }
});

test('Ctrl+B ve Ctrl+I seçimi sarar ve geri açar', () => {
    expect(runSelect('a [b] c', 'Mod-b')).toBe('a **[b]** c');
    expect(runSelect('a **[b]** c', 'Mod-b')).toBe('a [b] c');
    expect(runSelect('a [b] c', 'Mod-i')).toBe('a *[b]* c');
});

test.each([
    ['a [**b**] c', 'Mod-b', 'a [b] c'],
    ['a ***[b]*** c', 'Mod-b', 'a *[b]* c'],
    ['a ***[b]*** c', 'Mod-i', 'a **[b]** c'],
    ['a[ b ]c', 'Mod-b', 'a[ **b** ]c'],
    ['a [b **c** d] e', 'Mod-b', 'a **[b c d]** e'],
    ['a [b **c] d** e', 'Mod-b', 'a **[b c] d** e'],
    ['a [**b]** c', 'Mod-b', 'a [b] c'],
    ['a [***b]*** c', 'Mod-b', 'a [*b]* c'],
    ['ab[, c]', 'Mod-b', 'ab**[, c]**'],
    ['ab**[, c]**', 'Mod-b', 'ab[, c]'],
    ['a **[b]** c', 'Mod-i', 'a ***[b]*** c'],
    ['# [a\n\n- b\n  - c]', 'Mod-b', '# **[a**\n\n- **b**\n  - **c]**'],
    ['# **[a**\n\n- **b**\n  - **c]**', 'Mod-b', '# [a\n\n- b\n  - c]'],
    ['[a\n\n```\nb\n```\n\nc]', 'Mod-i', '*[a*\n\n```\nb\n```\n\n*c]*'],
    ['> [a\n> b\n>\n> c]', 'Mod-b', '> **[a\n> b**\n>\n> **c]**'],
    ['```\n[a]\n```', 'Mod-b', '```\n[a]\n```'],
    ['`a [b] c`', 'Mod-b', '`a [b] c`'],
])('%j seçimi %s ile %j olur', (before, key, after) => expect(runSelect(before, key)).toBe(after));

test.each([
    ['bir ik|i üç', 'Mod-b', 'bir **ik|i** üç'],
    ['bir ik|i üç', 'Mod-b Mod-b', 'bir ik|i üç'],
    ['iki|', 'Mod-i', '*iki|*'],
    ['- |iki', 'Mod-b', '- **|iki**'],
    ['a |', 'Mod-b', 'a **|**'],
    ['a |', 'Mod-b Mod-i', 'a ***|***'],
    ['a |', 'Mod-b Mod-i Mod-b', 'a *|*'],
    ['a |', 'Mod-b Mod-b', 'a |'],
    ['|', 'Mod-i Mod-i', '|'],
    ['**bir ik|i**', 'Mod-b', 'bir ik|i'],
    ['**|a**', 'Mod-b', '|a'],
    ['```\na|\n```', 'Mod-b', '```\na|\n```'],
    ['`a|`', 'Mod-i', '`a|`'],
])('%j seçimsiz %s ile %j olur', (before, keys, after) => expect(run(before, keys)).toBe(after));

test.each([
    ['**a|**', 'Mod-b', '**a**|'],
    ['**a**|', 'Mod-b', '**a|**'],
    ['**a**|b', 'Mod-b', '**a|**b'],
    ['*a|*', 'Mod-i', '*a*|'],
    ['*a*|', 'Mod-i', '*a|*'],
    ['_a|_', 'Mod-i', '_a_|'],
    ['__a__|', 'Mod-b', '__a|__'],
    ['# [**a|**](b)', 'Mod-b', '# [**a**|](b)'],
    ['***a|***', 'Mod-b', '***a**|*'],
    ['***a|***', 'Mod-i', '***a*|**'],
    ['***a|***', 'Mod-b Mod-i', '***a***|'],
    ['***a|***', 'Mod-i Mod-b', '***a***|'],
    ['***a|***', 'Mod-b Mod-b', '***a|***'],
    ['***a|***', 'Mod-i Mod-i', '***a|***'],
    ['***a***|', 'Mod-b', '***a*|**'],
    ['***a***|', 'Mod-i', '***a**|*'],
    ['**_a|_**', 'Mod-i Mod-b', '**_a_**|'],
    ['*a|***b**', 'Mod-i', '*a*|**b**'],
    ['*a **b|***', 'Mod-b', '*a **b**|*'],
    ['*a **b**|*', 'Mod-b', '*a **b|***'],
    ['*a **b**|*', 'Mod-i', '*a **b***|'],
    ['*a **b***|', 'Mod-i', '*a **b**|*'],
    ['**a *b|***', 'Mod-i', '**a *b*|**'],
    ['**a *b*|**', 'Mod-b', '**a *b***|'],
])('kapanan işarette %j %s ile yalnızca imleci taşır: %j', (before, keys, after) =>
    expect(run(before, keys)).toBe(after),
);

test.each([
    ['*a **b|***', 'Mod-i', 'a **b|**'],
    ['**a *b|***', 'Mod-b', 'a *b|*'],
])('önünde başka işaret kapanan biçim %j %s ile kalkar: %j', (before, key, after) =>
    expect(run(before, key)).toBe(after),
);

test('kapanan işaretin önündeki boşluk işaretin arkasına geçer', () => {
    expect(run('**a |**', 'Mod-b')).toBe('**a** |');
    expect(run('***a |***', 'Mod-i')).toBe('***a* |**');
    expect(run('a |** b', 'Mod-b')).toBe('a **|**** b');
});

test('kod bloğunun içindeki yıldızlar işaret sayılmaz', () => {
    expect(run('```md\n**a|**\n```', 'Mod-b')).toBe('```md\n**a|**\n```');
});

test('tabloda Ctrl+B bir şey yapmaz', () => {
    expect(run('| a‸ |\n| - |', 'Mod-b', '‸')).toBe('| a‸ |\n| - |');
});
