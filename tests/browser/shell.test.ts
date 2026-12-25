import { undo } from '@codemirror/commands';
import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { errorOf, SETTINGS, WINDOW_BOX } from '../disk';
import { loadFonts } from './editor';
import {
    button,
    closeShell,
    cursor,
    dialog,
    dirtyDots,
    editor,
    editorText,
    emulate,
    fileButton,
    FOLDER,
    menuItems,
    NOTE,
    notice,
    opacityOf,
    openDocRows,
    openDocs,
    openNote,
    openShell,
    OTHER,
    OUTSIDE,
    RECIPE,
    screenOf,
    sideBar,
    statusBar,
    titleBar,
    treeItem,
    treeItems,
} from './shell';

const FADED = 0.35;
const MISSING = 'Bu dosya diskte bulunamadı. Kaydedersen yeniden oluşturulur.';

const type = (keys: string) => userEvent.keyboard(keys);
const focused = () => document.activeElement as HTMLElement;
const refocusWindow = () => window.dispatchEvent(new Event('focus'));
const isEditorFocused = () => editor().hasFocus;

const isQuiet = async () => {
    await expect.poll(() => opacityOf(titleBar())).toBe(0);
    await expect.poll(() => opacityOf(statusBar())).toBe(0);
};

const isAwake = async () => {
    await expect.poll(() => opacityOf(titleBar())).toBe(1);
    await expect.poll(() => opacityOf(statusBar())).toBe(1);
};

const lastSettings = (disk: Awaited<ReturnType<typeof openShell>>) =>
    disk.backend.saveSettings.mock.lastCall?.[0];

beforeAll(loadFonts);

afterEach(async () => {
    closeShell();
    await emulate([]);
    await page.viewport(1200, 820);
});

describe('açılış', () => {
    test('editör belgeler gelmeden kurulmaz, pencere hazır olunca görünür', async () => {
        const { backend } = await openNote();

        expect(editorText()).toBe('# Bir\n\nmetin');
        expect(isEditorFocused()).toBe(true);
        expect(fileButton().textContent).toContain('Not.md');
        expect(backend.window.show).toHaveBeenCalledOnce();
    });

    test('çubuklar pencerenin kenarlarında, belge aralarında durur', async () => {
        const bounds = (element: Element) => {
            const { top, bottom } = element.getBoundingClientRect();

            return [top, bottom];
        };
        const main = document.getElementsByTagName('main');
        const { remove } = await openNote();

        expect(bounds(titleBar())).toEqual([0, 44]);
        expect(bounds(sideBar()!)).toEqual([0, 820]);
        expect(bounds(main[0]!)).toEqual([44, 776]);
        expect(bounds(statusBar())).toEqual([776, 820]);

        remove(NOTE);
        refocusWindow();
        await expect.poll(notice).not.toBeNull();

        const [top, bottom] = bounds(notice()!);

        expect(top).toBe(44);
        expect(bounds(main[0]!)).toEqual([bottom, 776]);
        expect(bounds(statusBar())).toEqual([776, 820]);
    });

    test('ilk açılışta iki kısayol satırı görünür ve ilk harfle kalkar', async () => {
        await openShell();

        await expect.element(button(/^Dosya aç/)).toBeVisible();
        await expect.element(button(/^Klasör aç Ctrl/)).toBeVisible();

        await type('a');

        expect(editorText()).toBe('# a');
        await expect.element(button(/^Dosya aç/)).not.toBeInTheDocument();
        await expect.element(button(/^Klasör aç Ctrl/)).not.toBeInTheDocument();
    });

    test('belgeyle açılınca kısayol satırları yoktur', async () => {
        await openNote('');

        await expect.element(button(/^Dosya aç/)).not.toBeInTheDocument();
    });

    test('kısayol satırı metinle aynı çizgide başlar', async () => {
        await openShell();

        const hint = [...document.querySelectorAll('main button span')][0]!;
        const { paddingLeft } = getComputedStyle(editor().contentDOM);
        const textLeft = editor().contentDOM.getBoundingClientRect().left + parseFloat(paddingLeft);

        expect(hint.getBoundingClientRect().left).toBeCloseTo(textLeft, 0);
    });

    test('ayarlar okunamazsa da pencere boş belgeyle açılır', async () => {
        await openShell({
            prepare: ({ backend }) => {
                backend.loadSettings.mockRejectedValue(errorOf('denied'));
                backend.recoveryList.mockRejectedValue(errorOf('denied'));
            },
        });

        expect(fileButton().textContent).toContain('Adsız');
        expect(sideBar()).toBeNull();
        await type('a');
        expect(editorText()).toBe('# a');
    });

    test('ilk açılışta kenar çubuğu kapalıdır, klasör seçince açılır', async () => {
        const { backend } = await openShell({ files: { [NOTE]: 'a' } });

        expect(sideBar()).toBeNull();

        backend.pickFolder.mockResolvedValueOnce({ path: FOLDER, name: 'Notlar' });
        await userEvent.click(button(/^Klasör aç Ctrl/));

        await expect.poll(sideBar).not.toBeNull();
        expect(treeItems().map(({ title }) => title)).toEqual(['Not.md']);
    });

    test('okunamayan son klasör uyarısız atlanır ve unutulur', async () => {
        const disk = await openShell({ settings: { lastFolder: 'E:\\Yok' } });

        expect(treeItems()).toEqual([]);
        expect(notice()).toBeNull();
        await expect.poll(() => lastSettings(disk)?.lastFolder).toBeNull();
    });

    test('kurtarılan belge kaydedilmemiş gelir', async () => {
        await openShell({
            prepare: ({ copies }) => {
                copies.set('a', {
                    id: 'a',
                    path: null,
                    name: 'Adsız',
                    text: 'kurtarılan',
                    eol: 'lf',
                    bom: false,
                    version: null,
                });
            },
        });

        expect(editorText()).toBe('kurtarılan');
        expect(dirtyDots(titleBar())).toBe(1);
    });
});

describe('FreeMD ile açma', () => {
    const LAUNCHED = 'D:\\İndirilenler\\Çalışma notu.md';
    const FILES = { [LAUNCHED]: '# Verilen', [OUTSIDE]: 'dış' };

    test('başlangıçta verilen dosya son dosyanın yerine gelir, son klasör listelenir', async () => {
        await openNote('metin', {
            files: FILES,
            prepare: ({ launch }) => launch(LAUNCHED, OUTSIDE),
        });

        expect(editorText()).toBe('# Verilen');
        expect(openDocs()).toEqual(['Çalışma notu.md', 'Dışarıda.md']);
        expect(treeItem('Not.md')).toBeDefined();
    });

    test('ikinci açılışın dosyası gösterilir, yazılan metin kaydedilmemiş kalır', async () => {
        const disk = await openNote('metin', { files: FILES });

        await type('a');
        await isQuiet();
        disk.launch(LAUNCHED);
        await expect.poll(editorText).toBe('# Verilen');
        await isAwake();
        expect(isEditorFocused()).toBe(true);
        expect(dirtyDots(treeItem('Not.md'))).toBe(1);

        await userEvent.click(treeItem('Not.md'));
        await expect.poll(editorText).toBe('ametin');
    });

    test('dosyasız ikinci açılış hiçbir şeyi değiştirmez', async () => {
        const disk = await openNote('metin');

        await type('a');
        await disk.backend.window.close();
        await expect.poll(() => dialog().open).toBe(true);
        disk.launch();
        await expect.poll(() => disk.backend.takeLaunchPaths.mock.calls.length).toBe(3);

        expect(dialog().open).toBe(true);
        expect(editorText()).toBe('ametin');
    });

    test('sayfa açılırken gelen dosya kaybolmaz', async () => {
        await openNote('metin', {
            files: FILES,
            prepare: ({ backend, launch, read }) => {
                backend.readFile.mockImplementationOnce(async (path) => {
                    launch(LAUNCHED);

                    return read(path);
                });
            },
        });

        expect(editorText()).toBe('# Verilen');
        expect(openDocs()).toEqual(['Çalışma notu.md']);
    });

    test('kapatma sorusunu geri çeker, sonra yeniden sorulur', async () => {
        const disk = await openNote('metin', { files: FILES });

        await type('a');
        await disk.backend.window.close();
        await expect.poll(() => dialog().open).toBe(true);
        disk.launch(LAUNCHED);

        await expect.poll(editorText).toBe('# Verilen');
        expect(dialog().open).toBe(false);
        await expect.poll(isEditorFocused).toBe(true);
        expect(disk.backend.window.destroy).not.toHaveBeenCalled();
        expect(disk.fileAt(NOTE)!.text).toBe('metin');

        await disk.backend.window.close();
        await expect.poll(() => dialog().open).toBe(true);
        expect(dialog().querySelector('li')!.textContent.trim()).toBe('Not.md');
    });

    test('kapanmadan önce kaydederken açılan dosya pencereyi açık tutar', async () => {
        const disk = await openNote('metin', { files: FILES });

        await type('a');
        await disk.backend.window.close();
        await expect.poll(() => dialog().open).toBe(true);

        const release = disk.hold('saveFile');

        await userEvent.click(button('Kaydet'));
        disk.launch(LAUNCHED);
        await expect.poll(editorText).toBe('# Verilen');
        release();

        await expect.poll(() => disk.fileAt(NOTE)!.text).toBe('ametin');
        await expect.poll(() => dirtyDots(treeItem('Not.md'))).toBe(0);
        expect(disk.backend.window.destroy).not.toHaveBeenCalled();

        await disk.backend.window.close();
        await expect.poll(() => disk.backend.window.destroy.mock.calls.length).toBe(1);
    });
});

describe('sessiz mod', () => {
    test('yazınca başlar, fare oynayınca biter', async () => {
        await openNote();
        await userEvent.hover(titleBar());
        await type('a');

        await isQuiet();
        await expect.poll(() => opacityOf(sideBar()!)).toBeCloseTo(FADED);

        await userEvent.hover(statusBar());

        await isAwake();
        await expect.poll(() => opacityOf(sideBar()!)).toBe(1);
    });

    test('Tab ile odak başlık çubuğuna geçince biter', async () => {
        await openNote('metin');
        await type('a');
        await isQuiet();

        while (!titleBar().contains(focused())) await userEvent.tab({ shift: true });

        await isAwake();
    });

    test('kenar çubuğu düğmesi sessizken de tıklanabilir yerde kalır', async () => {
        await openNote();
        await type('a');
        await isQuiet();

        expect(document.elementFromPoint(28, 22)?.closest('button')?.ariaLabel).toBe(
            'Kenar çubuğunu aç veya kapat',
        );
    });

    test('gerçekten oynamayan fare bitirmez', async () => {
        await openNote();
        await type('a');
        editor().contentDOM.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));

        await isQuiet();
    });

    test.each([
        ['Ctrl+B', '{Control>}b{/Control}'],
        ['Ctrl+S', '{Control>}s{/Control}'],
        ['ok tuşu', '{ArrowRight}'],
        ['geri alma', '{Control>}z{/Control}'],
    ])('%s ile başlamaz', async (_name, keys) => {
        await openNote();
        await type(keys);
        await type('{ArrowLeft}');

        expect(opacityOf(titleBar())).toBe(1);
        expect(document.querySelector('.is-quiet')).toBeNull();
    });

    test('menü açıkken yazılan harf belgeye gitmez ve başlatmaz', async () => {
        await openNote();
        await userEvent.click(fileButton());
        await type('a');

        expect(editorText()).toBe('# Bir\n\nmetin');
        expect(document.querySelector('.is-quiet')).toBeNull();
    });

    test('uyarı satırını gizlemez', async () => {
        const { remove } = await openNote();

        remove(NOTE);
        refocusWindow();
        await expect.poll(() => notice()?.textContent).toContain(MISSING);

        await type('a');
        await isQuiet();

        expect(opacityOf(notice()!)).toBe(1);
    });

    test('azaltılmış harekette geçiş süresi 0 olur', async () => {
        await openNote();
        expect(getComputedStyle(titleBar()).transitionDuration).toBe('0.5s');

        await emulate([{ name: 'prefers-reduced-motion', value: 'reduce' }]);

        for (const element of [titleBar(), statusBar(), sideBar()!]) {
            expect(getComputedStyle(element).transitionDuration).toBe('0s');
        }
    });
});

describe('dosya menüsü', () => {
    test('altı komutu sırayla ve kısayollarıyla gösterir', async () => {
        await openNote();
        expect(fileButton().ariaExpanded).toBe('false');

        await userEvent.click(fileButton());

        expect(fileButton().ariaExpanded).toBe('true');
        expect(
            menuItems().map((item) => [...item.children].map(({ textContent }) => textContent)),
        ).toEqual([
            ['Yeni', 'Ctrl N'],
            ['Dosya aç', 'Ctrl O'],
            ['Klasör aç', 'Ctrl Shift O'],
            ['Kaydet', 'Ctrl S'],
            ['Farklı kaydet', 'Ctrl Shift S'],
            ['Dışa aktar', 'Ctrl E'],
        ]);
    });

    test('ok tuşları gezer, Esc kapatır ve odağı geri verir', async () => {
        await openNote();
        fileButton().focus();
        await type('{Enter}');

        const indexOfFocused = () => menuItems().indexOf(focused());

        await expect.poll(indexOfFocused).toBe(0);

        for (const [key, index] of [
            ['ArrowDown', 1],
            ['ArrowUp', 0],
            ['ArrowUp', 5],
            ['ArrowDown', 0],
            ['End', 5],
            ['Home', 0],
        ] as const) {
            await type(`{${key}}`);
            expect(indexOfFocused()).toBe(index);
        }

        await type('{Escape}');

        await expect.poll(menuItems).toEqual([]);
        expect(focused()).toBe(fileButton());
    });

    test('fareyle açılıp Esc ile kapanınca yazmaya devam edilir', async () => {
        await openNote('metin', { files: { [NOTE]: 'metin' } });
        await userEvent.click(fileButton());
        await expect.poll(() => focused().role).toBe('menu');
        expect(focused().getBoundingClientRect().top).toBe(46);
        await type('{ArrowDown}');
        expect(menuItems().indexOf(focused())).toBe(0);
        await type('{Escape}a ');

        expect(editorText()).toBe('a metin');
        expect(menuItems()).toEqual([]);
    });

    test('dışarı tıklayınca ve Tab ile kapanır', async () => {
        await openNote();
        // as tauri does on a drag region, so the focus stays in the menu
        titleBar().addEventListener('mousedown', (event) => {
            if (event.target === titleBar()) event.preventDefault();
        });
        await userEvent.click(fileButton());
        await userEvent.click(titleBar(), { position: { x: 30, y: 20 } });
        await expect.poll(menuItems).toEqual([]);

        await userEvent.click(fileButton());
        await expect.poll(() => menuItems().length).toBe(6);
        await userEvent.tab();
        await expect.poll(menuItems).toEqual([]);
    });

    test.each([
        ['fareyle', async () => userEvent.click(menuItems()[0]!)],
        ['klavyeyle', async () => type('{ArrowDown}{Enter}')],
    ])('%s seçilen komut çalışır ve odak belgeye döner', async (_name, pick) => {
        await openNote();
        await userEvent.click(fileButton());
        await expect.poll(() => menuItems().length).toBe(6);
        await pick();

        await expect.poll(menuItems).toEqual([]);
        await expect.poll(editorText).toBe('');
        expect(fileButton().textContent).toContain('Adsız');
        expect(isEditorFocused()).toBe(true);
    });
});

describe('kısayollar', () => {
    test('Ctrl+N boş belge açar', async () => {
        await openNote();
        await type('{Control>}n{/Control}');

        await expect.poll(editorText).toBe('');
        expect(openDocs()).toEqual(['Adsız']);
    });

    test('Ctrl+O seçilen dosyayı açar', async () => {
        const { backend, read } = await openNote();

        backend.pickFile.mockResolvedValueOnce(read(OTHER));
        await type('{Control>}o{/Control}');

        await expect.poll(editorText).toBe('başka');
    });

    test('Ctrl+Shift+O klasörü kenar çubuğunda listeler', async () => {
        const disk = await openShell({
            settings: { sidebarTab: 'outline' },
            files: { [NOTE]: 'a', [RECIPE]: 'b' },
        });

        disk.backend.pickFolder.mockResolvedValueOnce({ path: FOLDER, name: 'Notlar' });
        await type('{Control>}{Shift>}o{/Shift}{/Control}');

        await expect
            .poll(() => treeItems().map(({ title }) => title))
            .toEqual(['Tarifler', 'Not.md']);
        await expect.poll(() => lastSettings(disk)?.lastFolder).toBe(FOLDER);
    });

    test('Ctrl+S kaydeder, değişmemiş belgede yazmaz', async () => {
        const { backend, fileAt } = await openNote('metin');

        await type('{Control>}s{/Control}');
        expect(backend.saveFile).not.toHaveBeenCalled();

        await type('a{Control>}s{/Control}');

        await expect.poll(() => fileAt(NOTE)!.text).toBe('ametin');
        await expect.poll(() => dirtyDots(titleBar())).toBe(0);
    });

    test('Ctrl+Shift+S yeni yola kaydeder ve listede gösterir', async () => {
        const { backend, fileAt } = await openNote('metin');
        const copy = `${FOLDER}\\Kopya.md`;

        backend.pickSavePath.mockResolvedValueOnce(copy);
        await type('{Control>}{Shift>}s{/Shift}{/Control}');

        await expect.poll(() => fileAt(copy)?.text).toBe('metin');
        await expect.poll(() => treeItem('Kopya.md')?.ariaCurrent).toBe('true');
        expect(openDocs()).toEqual([]);
    });

    test('Ctrl+E dışa aktarmaya geçer, editör ve imleç yerinde kalır', async () => {
        await openNote();
        await type('{ArrowDown}{ArrowDown}{ArrowRight}');

        const place = cursor();

        await type('{Control>}e{/Control}');

        expect(screenOf()).toBe('export');
        expect(cursor()).toBe(place);
        await expect.element(page.getByRole('textbox', { name: 'Belge' })).toBeVisible();
    });

    test('Ctrl+\\ kenar çubuğunu kapatıp açar', async () => {
        const disk = await openNote();

        await type('{Control>}\\{/Control}');
        await expect.poll(sideBar).toBeNull();
        await expect.poll(() => lastSettings(disk)?.sidebarOpen).toBe(false);

        await type('{Control>}\\{/Control}');
        await expect.poll(sideBar).not.toBeNull();
    });

    test('odak editörde değilken de çalışır', async () => {
        await openNote();
        treeItem('Not.md').focus();
        await type('{Control>}n{/Control}');
        await expect.poll(() => fileButton().textContent).toContain('Adsız');

        focused().blur();
        await type('{Control>}\\{/Control}');
        await expect.poll(sideBar).toBeNull();
    });

    test('kapatma sorusu açıkken çalışmaz', async () => {
        const { backend } = await openNote();

        await type('a');
        await backend.window.close();
        await expect.poll(() => dialog().open).toBe(true);
        await type('{Control>}s{/Control}{Control>}\\{/Control}');

        expect(backend.saveFile).not.toHaveBeenCalled();
        expect(sideBar()).not.toBeNull();
    });
});

describe('başlık çubuğu', () => {
    test('kaydedilmemiş belgenin noktası başlıkta ve listede görünür', async () => {
        await openNote();
        expect(dirtyDots(document.body)).toBe(0);

        await type('a');

        await expect.poll(() => dirtyDots(titleBar())).toBe(1);
        expect(dirtyDots(treeItem('Not.md'))).toBe(1);
        expect(dirtyDots(treeItem('Başka.md'))).toBe(0);
    });

    test('pencere düğmeleri pencereyi yönetir', async () => {
        const { backend } = await openNote();

        await userEvent.click(button('Simge durumuna küçült'));
        await userEvent.click(button('Ekranı kapla'));
        expect(backend.window.minimize).toHaveBeenCalledOnce();
        expect(backend.window.toggleMaximize).toHaveBeenCalledOnce();

        backend.window.isMaximized.mockResolvedValue(true);
        window.dispatchEvent(new Event('resize'));
        await expect.element(button('Önceki boyuta getir')).toBeVisible();

        await userEvent.click(button('Kapat'));
        await expect.poll(() => backend.window.destroy.mock.calls.length).toBe(1);
    });

    test('boş yerleri pencereyi sürükler', async () => {
        await openNote();

        for (const [x, y] of [
            [400, 20],
            [900, 20],
            [150, 20],
        ] as const) {
            const target = document.elementFromPoint(x, y)!;

            expect(target.hasAttribute('data-tauri-drag-region')).toBe(true);
        }
    });

    test('uzun ad pencere düğmelerini itmez', async () => {
        const path = `${FOLDER}\\${'Çok uzun bir dosya adı '.repeat(12)}.md`;

        await page.viewport(400, 600);
        await openShell({ settings: { lastFile: path }, files: { [path]: 'a' } });

        const { right } = page
            .getByRole('button', { name: 'Kapat' })
            .element()
            .getBoundingClientRect();

        expect(right).toBe(400);
        expect(fileButton().scrollWidth).toBeLessThanOrEqual(fileButton().clientWidth);
    });
});

test('fareyle basılan çubuk düğmeleri imleci belgeden almaz', async () => {
    await openNote('metin');

    for (const name of ['Gece görünümüne geç', 'Kenar çubuğunu aç veya kapat', 'Ekranı kapla']) {
        await userEvent.click(button(name));
        await type('a');
    }

    expect(editorText()).toBe('aaametin');
});

describe('dosya listesi', () => {
    const titles = () => treeItems().map(({ title }) => title);

    test('klasör tıklanınca okunur ve açılır, yenilenince açık kalır', async () => {
        const { backend, put } = await openNote();

        expect(titles()).toEqual(['Tarifler', 'Başka.md', 'Not.md']);
        expect(treeItem('Tarifler').ariaExpanded).toBe('false');
        expect(backend.listFolder.mock.calls).toEqual([[FOLDER]]);

        await userEvent.click(treeItem('Tarifler'));

        await expect.poll(titles).toEqual(['Tarifler', 'Ekmek.md', 'Başka.md', 'Not.md']);
        expect(treeItem('Tarifler').ariaExpanded).toBe('true');
        expect(treeItem('Ekmek.md').ariaLevel).toBe('2');

        put(`${FOLDER}\\Tarifler\\Çorba.md`, 'c');
        refocusWindow();
        await expect
            .poll(titles)
            .toEqual(['Tarifler', 'Çorba.md', 'Ekmek.md', 'Başka.md', 'Not.md']);

        await userEvent.click(treeItem('Tarifler'));
        await expect.poll(titles).toEqual(['Tarifler', 'Başka.md', 'Not.md']);
    });

    test('dosya tıklanınca açılır ve odak belgeye geçer', async () => {
        await openNote();
        await userEvent.click(treeItem('Başka.md'));

        await expect.poll(editorText).toBe('başka');
        expect(treeItem('Başka.md').ariaCurrent).toBe('true');
        expect(treeItem('Not.md').ariaCurrent).toBe('false');
        await expect.poll(isEditorFocused).toBe(true);
    });

    test('Tab ile girilir, ok tuşları ve Enter ile kullanılır', async () => {
        await openNote();
        await userEvent.click(button('Anahat'));
        await userEvent.click(button('Dosyalar'));
        await userEvent.tab();
        await userEvent.tab();
        expect(focused().title).toBe('Not.md');

        for (const [key, title] of [
            ['Home', 'Tarifler'],
            ['ArrowDown', 'Başka.md'],
            ['ArrowUp', 'Tarifler'],
            ['End', 'Not.md'],
            ['Home', 'Tarifler'],
        ] as const) {
            await type(`{${key}}`);
            expect(focused().title).toBe(title);
        }

        await type('{ArrowRight}');
        await expect.poll(() => treeItem('Tarifler').ariaExpanded).toBe('true');
        await type('{ArrowRight}');
        expect(focused().title).toBe('Ekmek.md');
        await type('{ArrowLeft}');
        expect(focused().title).toBe('Tarifler');
        await type('{ArrowRight}{Enter}');

        await expect.poll(editorText).toBe('# Ekmek');
    });

    test('klasör dışındaki ve adsız belgeler üstte durur', async () => {
        const { backend, read } = await openNote('metin', { files: { [OUTSIDE]: 'dış' } });

        expect(openDocs()).toEqual([]);

        backend.pickFile.mockResolvedValueOnce(read(OUTSIDE));
        await type('{Control>}o{/Control}');
        await expect.poll(openDocs).toEqual(['Dışarıda.md']);

        await type('{Control>}n{/Control}a');
        await expect.poll(openDocs).toEqual(['Dışarıda.md', 'Adsız']);

        await userEvent.click(openDocRows()[0]!);
        await expect.poll(editorText).toBe('dış');
        await userEvent.click(openDocRows()[1]!);
        await expect.poll(editorText).toBe('# a');
    });

    test('diskten silinen açık belge listeden kaybolmaz', async () => {
        const { remove } = await openNote();

        remove(NOTE);
        refocusWindow();

        await expect.poll(openDocs).toEqual(['Not.md']);
        expect(titles()).toEqual(['Tarifler', 'Başka.md']);
    });

    test('klasör yokken sessiz bir satır klasör açtırır', async () => {
        const { backend } = await openNote('metin', { settings: { lastFolder: null } });

        backend.pickFolder.mockResolvedValueOnce({ path: FOLDER, name: 'Notlar' });
        await userEvent.click(button('Klasör aç'));

        await expect.poll(titles).toEqual(['Tarifler', 'Başka.md', 'Not.md']);
        await expect.element(button('Klasör aç')).not.toBeInTheDocument();
    });

    test('okunamayan klasör uyarıyla söylenir', async () => {
        const { backend } = await openNote();

        backend.listFolder.mockRejectedValueOnce(errorOf('denied'));
        await userEvent.click(treeItem('Tarifler'));

        await expect.poll(() => notice()?.role).toBe('alert');
        expect(notice()!.textContent).toContain('Bu klasör okunamadı');
        expect(treeItem('Tarifler').ariaExpanded).toBe('false');
    });
});

describe('anahat', () => {
    const SOURCE = '# Bir\n\nmetin\n\n## İki\n\nmetin\n\n## Üç\n\nson';
    const headings = () => [...document.querySelectorAll<HTMLElement>('nav li button')];
    const active = () => headings().filter(({ ariaCurrent }) => ariaCurrent === 'true');

    test('tıklanan başlığa gider ve onu etkin gösterir', async () => {
        await openNote(SOURCE, { settings: { sidebarTab: 'outline' } });

        await expect.poll(() => headings().map(({ title }) => title)).toEqual(['Bir', 'İki', 'Üç']);
        expect(active().map(({ title }) => title)).toEqual(['Bir']);

        await userEvent.click(headings()[1]!);

        expect(editor().state.doc.lineAt(cursor()).text).toBe('## İki');
        expect(isEditorFocused()).toBe(true);
        await expect.poll(() => active().map(({ title }) => title)).toEqual(['İki']);
    });

    test('başlıksız belgede bunu söyler', async () => {
        await openNote('metin', { settings: { sidebarTab: 'outline' } });

        await expect.poll(() => sideBar()!.textContent).toContain('Bu belgede başlık yok');
    });

    test('seçilen sekme saklanır', async () => {
        const disk = await openNote();

        await userEvent.click(button('Anahat'));

        expect(button('Anahat').element().ariaPressed).toBe('true');
        await expect.poll(() => lastSettings(disk)?.sidebarTab).toBe('outline');
    });
});

describe('dar pencere', () => {
    const TOGGLE = 'Kenar çubuğunu aç veya kapat';

    test('kenar çubuğu kapalı başlar, belgenin üstüne açılır, sayfa yatay kaymaz', async () => {
        await page.viewport(700, 800);
        await openNote();

        expect(sideBar()).toBeNull();

        const { left, width } = editor().dom.getBoundingClientRect();

        await userEvent.click(button(TOGGLE));

        await expect.poll(sideBar).not.toBeNull();
        expect(editor().dom.getBoundingClientRect()).toMatchObject({ left, width });
        expect(document.elementFromPoint(100, 400)!.closest('nav')).toBe(sideBar());
        expect(document.documentElement.scrollWidth).toBe(700);
    });

    test('seçim yapınca, belgeye tıklayınca ve Esc ile kapanır', async () => {
        await page.viewport(700, 800);
        await openNote();

        await userEvent.click(button(TOGGLE));
        await userEvent.click(treeItem('Başka.md'));
        await expect.poll(sideBar).toBeNull();

        await userEvent.click(button(TOGGLE));
        await userEvent.click(editor().dom, { position: { x: 600, y: 400 } });
        await expect.poll(sideBar).toBeNull();

        await userEvent.click(button(TOGGLE));
        await type('{Escape}');
        await expect.poll(sideBar).toBeNull();
    });

    test('geniş pencerenin ayarını değiştirmez', async () => {
        const disk = await openNote();

        await page.viewport(700, 800);
        await expect.poll(sideBar).toBeNull();
        await userEvent.click(button(TOGGLE));
        await expect.poll(sideBar).not.toBeNull();
        await userEvent.click(button(TOGGLE));
        await expect.poll(sideBar).toBeNull();

        await page.viewport(1200, 820);
        await expect.poll(sideBar).not.toBeNull();
        await disk.backend.window.close();
        await expect.poll(() => lastSettings(disk)?.sidebarOpen).toBe(true);
    });
});

describe('kapatma', () => {
    const openTwoDirty = async () => {
        const disk = await openNote('metin');

        await type('a{Control>}n{/Control}b');
        await expect.poll(openDocs).toEqual(['Adsız']);
        await disk.backend.window.close();
        await expect.poll(() => dialog().open).toBe(true);

        return disk;
    };

    test('kaydedilmemiş belge yoksa hemen kapanır, önce ayarlar yazılır', async () => {
        const disk = await openNote();

        await disk.backend.window.close();

        await expect.poll(() => disk.backend.window.destroy.mock.calls.length).toBe(1);
        expect(dialog().open).toBe(false);
        expect(lastSettings(disk)).toEqual({
            ...SETTINGS,
            lastFile: NOTE,
            lastFolder: FOLDER,
            sidebarOpen: true,
            window: WINDOW_BOX,
        });
    });

    test('tek soru iki adı da listeler, odak Kaydet düğmesindedir', async () => {
        const { backend } = await openTwoDirty();

        const names = [...dialog().querySelectorAll('li')].map(({ textContent }) => textContent);

        expect(names.map((name) => name!.trim())).toEqual(['Not.md', 'Adsız']);
        expect(focused().textContent!.trim()).toBe('Kaydet');
        expect(backend.window.focus).toHaveBeenCalled();
        expect(backend.window.destroy).not.toHaveBeenCalled();
    });

    test('odak soruda kalır', async () => {
        await openTwoDirty();

        for (let i = 0; i < 7; i++) {
            await userEvent.tab();
            expect(dialog().contains(focused())).toBe(true);
        }

        for (let i = 0; i < 7; i++) {
            await userEvent.tab({ shift: true });
            expect(dialog().contains(focused())).toBe(true);
        }
    });

    test.each([
        ['Vazgeç', () => userEvent.click(button('Vazgeç'))],
        ['Esc', () => type('{Escape}')],
    ])('%s kapatmaz ve yeniden sorulabilir', async (_name, answer) => {
        const { backend } = await openTwoDirty();

        await answer();
        await expect.poll(() => dialog().open).toBe(false);
        expect(backend.window.destroy).not.toHaveBeenCalled();
        expect(editorText()).toBe('# b');

        await backend.window.close();
        await expect.poll(() => dialog().open).toBe(true);
    });

    test('Kaydet hepsini yazıp kapatır', async () => {
        const { backend, fileAt } = await openTwoDirty();
        const fresh = `${FOLDER}\\Yeni.md`;

        backend.pickSavePath.mockResolvedValueOnce(fresh);
        await userEvent.click(button('Kaydet'));

        await expect.poll(() => backend.window.destroy.mock.calls.length).toBe(1);
        expect(fileAt(NOTE)!.text).toBe('ametin');
        expect(fileAt(fresh)!.text).toBe('# b');
    });

    test('Kaydet hata alırsa kapatmaz, belge uyarısıyla görünür', async () => {
        const { backend } = await openTwoDirty();

        backend.saveFile.mockRejectedValueOnce(errorOf('denied'));
        await userEvent.click(button('Kaydet'));

        await expect.poll(() => notice()?.textContent).toContain('Bu dosyaya yazılamıyor');
        expect(dialog().open).toBe(false);
        expect(editorText()).toBe('ametin');
        expect(backend.window.destroy).not.toHaveBeenCalled();
    });

    test('Kaydetme hiçbir şey yazmadan kapatır, son dosya hatırlanır', async () => {
        const disk = await openNote('metin');

        await type('a');
        await disk.backend.window.close();
        await expect.poll(() => dialog().open).toBe(true);
        await userEvent.click(button('Kaydetme'));

        await expect.poll(() => disk.backend.window.destroy.mock.calls.length).toBe(1);
        expect(disk.fileAt(NOTE)!.text).toBe('metin');
        expect(disk.copies.size).toBe(0);
        expect(lastSettings(disk)?.lastFile).toBe(NOTE);
    });

    test('ayarlar yazılamazsa da kapanır', async () => {
        const { backend } = await openNote();

        backend.saveSettings.mockRejectedValue(errorOf('denied'));
        await backend.window.close();

        await expect.poll(() => backend.window.destroy.mock.calls.length).toBe(1);
    });

    test('beklenmeyen hatadan sonra yeniden sorar', async () => {
        const { backend } = await openTwoDirty();

        backend.window.destroy.mockRejectedValueOnce(new Error('olmadı'));
        await userEvent.click(button('Kaydetme'));
        await expect.poll(() => notice()?.textContent).toContain('Pencere kapatılamadı');

        await type('a');
        await expect.poll(editorText).toBe('# a');
        await backend.window.close();
        await expect.poll(() => dialog().open).toBe(true);
    });
});

describe('tema', () => {
    const theme = () => getComputedStyle(document.documentElement).colorScheme;
    const background = () => getComputedStyle(document.body).backgroundColor;

    test('seçilmemişse sistemi izler', async () => {
        await emulate([{ name: 'prefers-color-scheme', value: 'dark' }]);
        await openNote();
        await expect.element(button('Gündüz görünümüne geç')).toBeVisible();
        expect(background()).toBe('rgb(23, 24, 27)');

        await emulate([{ name: 'prefers-color-scheme', value: 'light' }]);
        await expect.element(button('Gece görünümüne geç')).toBeVisible();
        expect(background()).toBe('rgb(255, 255, 255)');
    });

    test('düğme seçimi saklar', async () => {
        await emulate([{ name: 'prefers-color-scheme', value: 'light' }]);

        const disk = await openNote();

        await userEvent.click(button('Gece görünümüne geç'));

        expect(theme()).toBe('dark');
        await expect.poll(() => lastSettings(disk)?.theme).toBe('dark');

        await userEvent.click(button('Gündüz görünümüne geç'));
        expect(theme()).toBe('light');
        await expect.poll(() => lastSettings(disk)?.theme).toBe('light');
    });

    test('saklanan seçim sistemden önce gelir', async () => {
        await emulate([{ name: 'prefers-color-scheme', value: 'light' }]);
        await openNote('metin', { settings: { theme: 'dark' } });

        expect(theme()).toBe('dark');
    });
});

describe('belgeler', () => {
    test('yolu uzun olan hata dar pencereye sığar', async () => {
        const { backend } = await openNote('metin', { settings: { sidebarOpen: false } });
        const message = `C:\\${'UzunKlasörAdı\\'.repeat(12)}Not.md: Diskte yer yok. (112)`;

        await page.viewport(400, 600);
        backend.saveFile.mockRejectedValueOnce({ kind: 'other', message });
        await type('a{Control>}s{/Control}');

        await expect.poll(() => notice()?.textContent).toContain(message);
        expect(notice()!.scrollWidth).toBe(notice()!.clientWidth);
    });

    test('kelime sayısı alt satırdadır', async () => {
        await openNote('bir iki üç');

        await expect.poll(() => statusBar().textContent).toContain('3 kelime');
    });

    test('dışarıda değişen temiz belge sessizce yenilenir', async () => {
        const { put } = await openNote('metin');

        put(NOTE, 'yeni metin');
        refocusWindow();

        await expect.poll(editorText).toBe('yeni metin');
        expect(dirtyDots(titleBar())).toBe(0);
        expect(notice()).toBeNull();
    });

    test('çakışmada diskteki hal seçilince belge temiz yüklenir', async () => {
        const { put } = await openNote('metin');

        await type('a');
        put(NOTE, 'diskteki');
        refocusWindow();
        await expect.poll(() => notice()?.role).toBe('status');
        await userEvent.click(button('Diskteki hali yükle'));

        await expect.poll(editorText).toBe('diskteki');
        await expect.poll(notice).toBeNull();
        expect(dirtyDots(titleBar())).toBe(0);
    });

    test('belgeler arasında geçince geri alma geçmişi kalır', async () => {
        await openNote('metin');
        await type('a');
        await userEvent.click(treeItem('Başka.md'));
        await expect.poll(editorText).toBe('başka');
        await userEvent.click(treeItem('Not.md'));
        await expect.poll(editorText).toBe('ametin');

        undo(editor());

        expect(editorText()).toBe('metin');
        await expect.poll(() => dirtyDots(titleBar())).toBe(0);
    });

    test('açılamayan bağlantı uyarıyla söylenir', async () => {
        const { backend } = await openNote('[a](https://a.b)\n\nson');

        backend.openLink.mockRejectedValueOnce(errorOf('denied'));
        await userEvent.click(document.querySelector('.fm-link')!, { modifiers: ['Control'] });

        await expect.poll(() => backend.openLink.mock.lastCall).toEqual(['https://a.b']);
        await expect.poll(() => notice()?.role).toBe('alert');
        expect(notice()!.textContent).toContain('Bu bağlantı açılamadı');
    });
});

describe('pencereye bırakılan dosya', () => {
    const drag = (type: string, target: Element, fill: (data: DataTransfer) => void) => {
        const dataTransfer = new DataTransfer();

        fill(dataTransfer);

        const event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer });

        target.dispatchEvent(event);

        return event;
    };
    const fillFile = (data: DataTransfer) => data.items.add(new File(['içerik'], 'a.md'));
    const fillText = (data: DataTransfer) => data.setData('text/plain', 'x');

    test('sayfayı değiştirmez ve içeriği belgeye girmez', async () => {
        await openNote('metin');

        for (const target of [editor().contentDOM, titleBar(), sideBar()!]) {
            expect(drag('dragover', target, fillFile).defaultPrevented).toBe(true);
            expect(drag('drop', target, fillFile).defaultPrevented).toBe(true);
        }

        await new Promise(requestAnimationFrame);
        expect(editorText()).toBe('metin');
    });

    test('metin editöre bırakılabilir, başka yere bırakılamaz', async () => {
        await openNote('metin');

        expect(drag('dragover', editor().contentDOM, fillText).defaultPrevented).toBe(false);
        expect(drag('drop', titleBar(), fillText).defaultPrevented).toBe(true);
    });
});

test('sağ tık menüsü yalnızca metin alanında açılır', async () => {
    await openNote();

    const isOpened = (target: Element) =>
        target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

    expect(isOpened(titleBar())).toBe(false);
    expect(isOpened(sideBar()!)).toBe(false);
    expect(isOpened(editor().contentDOM.firstElementChild!)).toBe(true);
});
