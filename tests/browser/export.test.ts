import { undo } from '@codemirror/commands';
import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { nextTick } from 'vue';
import type { ExportOptions, Settings } from '~/utils/backend';
import { errorOf, SETTINGS } from '../disk';
import { drag, loadFonts } from './editor';
import {
    button,
    closeShell,
    cursor,
    dialog,
    editor,
    editorText,
    emulate,
    fileButton,
    FOLDER,
    menuItems,
    NOTE,
    notice,
    openNote,
    openShell,
    OTHER,
    screenOf,
    sideBar,
} from './shell';

const RECIPE = `${FOLDER}\\Ekşi maya ekmeği.md`;
const PDF = 'D:\\Çıktı\\Ekşi maya ekmeği.pdf';
const SIDES = ['Üst', 'Sağ', 'Alt', 'Sol'] as const;
const EXPORT_KEYS = '{Control>}e{/Control}';
const SMALL_MARGIN = 'Sayfa numarası için alt boşluk en az 4 mm olmalı.';
const CLOSING = 'Dışa aktarma bitince pencere kapanacak.';

type Side = (typeof SIDES)[number];
type Disk = Awaited<ReturnType<typeof openShell>>;

const type = (keys: string) => userEvent.keyboard(keys);
const exportScreen = () => document.querySelector<HTMLElement>('.export-screen');
const openExport = async (text = '# Bir\n\nmetin', settings: Partial<Settings> = {}) => {
    const disk = await openShell({
        settings: { lastFile: RECIPE, lastFolder: FOLDER, ...settings },
        files: { [RECIPE]: text, [OTHER]: 'başka' },
    });

    await type(EXPORT_KEYS);
    await expect.poll(exportScreen).not.toBeNull();
    await expect.poll(frame).not.toBeNull();

    return disk;
};

const box = (side: Side) =>
    page.getByRole('spinbutton', { name: new RegExp(`^${side} `) }).element() as HTMLInputElement;
const boxes = () => SIDES.map((side) => +box(side).value);
const radio = (group: string, name: string) =>
    page.getByRole('radiogroup', { name: group }).getByRole('radio', { name, exact: true });
const choose = (group: string, name: string) =>
    userEvent.click(radio(group, name).element().closest('label')!);
const isChecked = (group: string, name: string) =>
    (radio(group, name).element() as HTMLInputElement).checked;
const pressed = () =>
    [...exportScreen()!.querySelectorAll('[aria-pressed="true"]')].map(({ textContent }) =>
        textContent.trim(),
    );
const fill = async (side: Side, text: string) => {
    await userEvent.click(box(side));
    await type(`{Control>}a{/Control}${text || '{Delete}'}`);
};

const frames = () => [...document.querySelectorAll('iframe')];
// what is seen: a frame that still loads is under the last one
const frame = () => frames().findLast((item) => getComputedStyle(item).zIndex === 'auto') ?? null;
const shownOptions = () => JSON.parse(/<!--(.*?)-->/.exec(frame()!.srcdoc)![1]!) as ExportOptions;
const paper = () => document.querySelector<HTMLElement>('.page')!.getBoundingClientRect();
const lines = () => [...document.querySelectorAll<HTMLElement>('.page [aria-hidden="true"]')];
const lineOf = (side: Side) =>
    lines().find(
        ({ dataset }) =>
            dataset.side === { Üst: 'top', Sağ: 'right', Alt: 'bottom', Sol: 'left' }[side],
    )!;
const centerOf = (element: Element): [number, number] => {
    const { left, top, width, height } = element.getBoundingClientRect();

    return [left + width / 2, top + height / 2];
};

const savedSettings = (disk: Disk) => disk.backend.saveSettings.mock.lastCall?.[0];
const saveButton = () => button(/olarak kaydet$|^Hazırlanıyor$/);
const save = () => userEvent.click(saveButton());

beforeAll(loadFonts);

afterEach(async () => {
    closeShell();
    await emulate([]);
    await page.viewport(1200, 820);
});

describe('boşluk kutuları', () => {
    test('saklanan değerler ve birim görünür', async () => {
        await openExport('metin', {
            exportPdf: { ...SETTINGS.exportPdf, margins: { top: 1, right: 2, bottom: 3, left: 4 } },
        });

        expect(boxes()).toEqual([1, 2, 3, 4]);
        expect(box('Sol').closest('label')!.textContent).toContain('mm');

        await choose('Biçim', 'HTML');
        expect(boxes()).toEqual([48, 48, 48, 48]);
        expect(box('Sol').closest('label')!.textContent).toContain('px');
    });

    test.each([
        ['200', 84],
        ['', 0],
        ['-5', 0],
        ['12.6', 13],
        ['35', 35],
    ])('sola %j yazıp çıkınca %i olur', async (text, expected) => {
        const disk = await openExport();

        await fill('Sol', text);
        expect(box('Sol').value).toBe(text);
        await userEvent.tab();

        await expect.poll(boxes).toEqual([20, 20, 20, expected]);
        await expect
            .poll(() => savedSettings(disk)?.exportPdf.margins)
            .toEqual({ top: 20, right: 20, bottom: 20, left: expected });
    });

    test('değer değişmese de kutu sınırdaki sayıya döner', async () => {
        await openExport();
        await fill('Sol', '200{Enter}');
        await expect.poll(() => box('Sol').value).toBe('84');
        await fill('Sol', '300{Enter}');

        await expect.poll(() => box('Sol').value).toBe('84');
    });

    test('yazarken değer uygulanmaz, Enter uygular', async () => {
        const disk = await openExport();

        await fill('Üst', '45');
        expect(shownMargin('top')).toBeCloseTo(20 / 297, 3);
        await type('{Enter}');

        await expect.poll(() => shownMargin('top')).toBeCloseTo(45 / 297, 3);
        await expect.poll(() => savedSettings(disk)?.exportPdf.margins.top).toBe(45);
    });

    test('yazarken önizleme yenilense de yazılan kalır', async () => {
        const { backend, hold } = await openExport();
        const release = hold('renderExport');

        await userEvent.click(button('Yazıyı büyüt'));
        await expect.poll(() => backend.renderExport.mock.calls.length).toBe(2);
        await fill('Sol', '4');
        release();
        await expect.poll(shownOptions).toMatchObject({ fontPt: 12 });
        expect(box('Sol').value).toBe('4');
        await type('0{Enter}');

        await expect.poll(boxes).toEqual([20, 20, 20, 40]);
    });

    test('ok tuşları 1, Shift ile 10 değiştirir, sınırı aşmaz', async () => {
        await openExport();
        await userEvent.click(box('Sol'));

        for (const [keys, expected] of [
            ['{ArrowUp}', 21],
            ['{ArrowDown}{ArrowDown}', 19],
            ['{Shift>}{ArrowUp}{/Shift}', 29],
            ['{Shift>}{ArrowDown}{ArrowDown}{ArrowDown}{/Shift}', 0],
            ['{Control>}a{/Control}80{ArrowUp}', 81],
            ['{Shift>}{ArrowUp}{/Shift}', 84],
        ] as const) {
            await type(keys);
            await expect.poll(() => box('Sol').value).toBe(expected.toString());
        }
    });

    test('ekrandan kısayolla çıkınca yazılmış sayı da uygulanır', async () => {
        const disk = await openExport();

        await fill('Sol', '35');
        await type(EXPORT_KEYS);

        await expect.poll(exportScreen).toBeNull();
        await expect.poll(() => savedSettings(disk)?.exportPdf.margins.left).toBe(35);
    });

    test('sınırı aşan saklanmış değer sınırda gösterilir', async () => {
        await openExport('metin', {
            exportPdf: {
                ...SETTINGS.exportPdf,
                margins: { top: 500, right: 500, bottom: 500, left: 500 },
            },
        });

        expect(boxes()).toEqual([118, 84, 118, 84]);
    });

    test('kâğıt ve yön değişince boşluklar yeni sayfaya sığar', async () => {
        const disk = await openExport();
        const saved = () => savedSettings(disk)?.exportPdf.margins;

        await fill('Sol', '84{Enter}');
        await fill('Üst', '118{Enter}');
        await choose('Kâğıt', 'A5');
        await expect.poll(boxes).toEqual([84, 20, 20, 59]);
        await expect.poll(saved).toEqual({ top: 84, right: 20, bottom: 20, left: 59 });

        await choose('Yön', 'Yatay');
        await expect.poll(boxes).toEqual([59, 20, 20, 59]);
        await expect.poll(saved).toEqual({ top: 59, right: 20, bottom: 20, left: 59 });
    });
});

const shownMargin = (side: 'top' | 'left') => {
    const area = frame()!.getBoundingClientRect();
    const { left, top, width, height } = paper();

    return side === 'top' ? (area.top - top) / height : (area.left - left) / width;
};

describe('çizgiler', () => {
    const dragLeftTo = (mm: number) => {
        const { left, top, width, height } = paper();

        return drag(centerOf(lineOf('Sol')), [left + (width * mm) / 210, top + height / 2]);
    };

    test('A4 dikeyde sol çizgi 40/210 yerine sürüklenince yalnızca sol 40 olur', async () => {
        await openExport();
        await dragLeftTo(40);

        await expect.poll(boxes).toEqual([20, 20, 20, 40]);
        expect(shownMargin('left')).toBeCloseTo(40 / 210, 3);
    });

    test.each([
        ['Üst', 0, 30, 'height'],
        ['Sağ', -30, 0, 'width'],
        ['Alt', 0, -30, 'height'],
        ['Sol', 30, 0, 'width'],
    ] as const)('%s çizgisi içeri çekilince boşluk büyür', async (side, x, y, dimension) => {
        await openExport();

        const [fromX, fromY] = centerOf(lineOf(side));
        const size = dimension === 'width' ? 210 : 297;
        const step = Math.round((30 / paper()[dimension]) * size);

        await drag([fromX, fromY], [fromX + x, fromY + y]);

        await expect.poll(() => +box(side).value).toBe(20 + step);
        expect(boxes().filter((value) => value === 20)).toHaveLength(3);
    });

    test('çizginin yanından tutulunca değer sıçramaz', async () => {
        await openExport();

        const [x, y] = centerOf(lineOf('Sol'));

        await drag([x + 10, y], [x + 10.5, y]);

        expect(boxes()).toEqual([20, 20, 20, 20]);
    });

    test('sınırda durur, kutu sürüklerken izler, tam sayı kalır', async () => {
        await openExport();

        const [x, y] = centerOf(lineOf('Sol'));
        const seen = new Set<string>();

        await userEvent.pointer([{ coords: { x, y }, keys: '[MouseLeft>]' }]);

        for (let i = 1; i <= 30; i++) {
            await userEvent.pointer([{ coords: { x: x + i * 20, y } }]);
            seen.add(box('Sol').value);
        }

        await userEvent.pointer([{ keys: '[/MouseLeft]' }]);

        expect(seen.size).toBeGreaterThan(5);
        for (const value of seen) expect(value).toMatch(/^\d+$/);
        expect(box('Sol').value).toBe('84');
    });

    test('Esc sürüklemeyi geri alır ve ekranda kalır', async () => {
        await openExport();

        const [x, y] = centerOf(lineOf('Sol'));

        await userEvent.pointer([
            { coords: { x, y }, keys: '[MouseLeft>]' },
            { coords: { x: x + 80, y } },
        ]);
        await expect.poll(() => +box('Sol').value).toBeGreaterThan(30);
        await type('{Escape}');
        await expect.poll(boxes).toEqual([20, 20, 20, 20]);

        await userEvent.pointer([{ coords: { x: x + 120, y } }, { keys: '[/MouseLeft]' }]);

        expect(boxes()).toEqual([20, 20, 20, 20]);
        expect(exportScreen()).not.toBeNull();

        await type('{Escape}');
        await expect.poll(exportScreen).toBeNull();
    });

    test('küçük önizlemede de fareyi izler', async () => {
        await page.viewport(500, 700);
        await openExport();
        await dragLeftTo(60);

        await expect.poll(() => +box('Sol').value).toBe(60);
    });

    test('tutma alanı çizgiden geniştir, imleç yönü gösterir, klavyeye kapalıdır', async () => {
        await openExport();

        expect(lines()).toHaveLength(4);
        expect(getComputedStyle(lineOf('Sol')).cursor).toBe('ew-resize');
        expect(getComputedStyle(lineOf('Üst')).cursor).toBe('ns-resize');
        expect(lineOf('Sol').getBoundingClientRect().width).toBe(28);
        for (const line of lines()) expect(line.tabIndex).toBe(-1);
    });
});

describe('ayarlar', () => {
    test('Geniş dört kenarı biçime göre doldurur, PDF değerleri HTML ile değişmez', async () => {
        await openExport();
        expect(pressed()).toEqual(['Normal']);

        await userEvent.click(button('Geniş'));
        await expect.poll(boxes).toEqual([32, 32, 32, 32]);
        expect(pressed()).toEqual(['Geniş']);

        await choose('Biçim', 'HTML');
        expect(pressed()).toEqual(['Normal']);
        await userEvent.click(button('Geniş'));
        await expect.poll(boxes).toEqual([96, 96, 96, 96]);

        await choose('Biçim', 'PDF');
        await expect.poll(boxes).toEqual([32, 32, 32, 32]);

        await fill('Alt', '31{Enter}');
        await expect.poll(pressed).toEqual([]);
    });

    test('HTML yalnızca kendi ayarlarını gösterir', async () => {
        await openExport();

        const groups = () =>
            [...document.querySelectorAll('[role="radiogroup"]')].map(
                (group) =>
                    document.getElementById(group.getAttribute('aria-labelledby')!)!.textContent,
            );

        expect(groups()).toEqual(['Biçim', 'Kâğıt', 'Yön']);
        await expect.element(page.getByRole('switch', { name: 'Sayfa numarası' })).toBeChecked();

        await choose('Biçim', 'HTML');

        expect(groups()).toEqual(['Biçim', 'Metin genişliği']);
        await expect.element(page.getByRole('switch')).not.toBeInTheDocument();
        await expect.element(button('HTML olarak kaydet')).toBeVisible();
    });

    test('yazı boyutu sınırları içinde değişir', async () => {
        const disk = await openExport('metin', {
            exportPdf: { ...SETTINGS.exportPdf, fontPt: 15 },
            exportHtml: { ...SETTINGS.exportHtml, fontPx: 15 },
        });
        const size = () => page.getByRole('group', { name: 'Yazı boyutu' }).element().textContent;

        await userEvent.click(button('Yazıyı büyüt'));
        await userEvent.click(button('Yazıyı büyüt'));
        expect(size()).toContain('16 pt');

        await choose('Biçim', 'HTML');
        await userEvent.click(button('Yazıyı küçült'));
        await userEvent.click(button('Yazıyı küçült'));
        expect(size()).toContain('14 px');
        await expect.poll(() => savedSettings(disk)?.exportPdf.fontPt).toBe(16);
        await expect.poll(() => savedSettings(disk)?.exportHtml.fontPx).toBe(14);
    });

    test('seçenekler ok tuşlarıyla da gezilir', async () => {
        await openExport();
        expect(document.activeElement).toBe(radio('Biçim', 'PDF').element());

        await type('{ArrowRight}');

        expect(isChecked('Biçim', 'HTML')).toBe(true);
    });

    test('4 mm altındaki alt boşlukta sayfa numarası için bir satır çıkar', async () => {
        await openExport();

        const hint = () => exportScreen()!.textContent.includes(SMALL_MARGIN);

        await fill('Alt', '4{Enter}');
        expect(hint()).toBe(false);
        await type('{ArrowDown}');
        await expect.poll(hint).toBe(true);
        expect(boxes()).toEqual([20, 20, 3, 20]);

        await userEvent.click(page.getByRole('switch', { name: 'Sayfa numarası' }));
        await expect.poll(hint).toBe(false);
    });

    test('yeniden açınca durur', async () => {
        await openExport();
        await fill('Sol', '40{Enter}');
        await choose('Kâğıt', 'Letter');
        await choose('Biçim', 'HTML');
        await choose('Metin genişliği', 'Tam');
        await type('{Escape}');
        await expect.poll(exportScreen).toBeNull();
        await type(EXPORT_KEYS);
        await expect.poll(exportScreen).not.toBeNull();

        expect(isChecked('Metin genişliği', 'Tam')).toBe(true);
        await choose('Biçim', 'PDF');
        expect(boxes()).toEqual([20, 20, 20, 40]);
        expect(isChecked('Kâğıt', 'Letter')).toBe(true);
    });
});

describe('önizleme', () => {
    test('betik çalıştıramayan bir çerçevededir ve sayfa kadar yer kaplar', async () => {
        await openExport();

        expect(frame()!.getAttribute('sandbox')).toBe('');
        expect(paper().width / paper().height).toBeCloseTo(210 / 297, 3);

        await choose('Yön', 'Yatay');
        await expect.poll(() => paper().width / paper().height).toBeCloseTo(297 / 210, 3);
    });

    test('metin alanı PDF ile aynı pikseldir, çerçeve yalnızca PDF için 8 katıdır', async () => {
        await openExport();

        const sizes = () =>
            [document.querySelector<HTMLElement>('.text-area')!, frame()!].map(
                ({ offsetWidth, offsetHeight }) => [offsetWidth, offsetHeight],
            );

        await fill('Sol', '40{Enter}');
        await fill('Sağ', '10{Enter}');
        await expect.poll(sizes).toEqual([
            [605, 972],
            [605 * 8, 972 * 8],
        ]);

        // 186 mm is 702.99 px, but print cuts each margin down before it rounds up
        await userEvent.click(button('Dar'));
        await expect.poll(sizes).toEqual([
            [704, 1032],
            [704 * 8, 1032 * 8],
        ]);

        expect(frame()!.srcdoc).toContain('width:round(12.5vw,1px)');

        await choose('Biçim', 'HTML');
        await expect.poll(sizes).toEqual([
            [1100 - 96, 760 - 96],
            [1100 - 96, 760 - 96],
        ]);
        expect(frame()!.srcdoc).not.toContain('12.5vw');
    });

    test('biçim değişince eski sayfa yenisi gelene kadar kendi ölçüsünde kalır', async () => {
        const { backend, hold } = await openExport();
        const release = hold('renderExport');
        const ratio = () =>
            frame()!.offsetWidth / document.querySelector<HTMLElement>('.text-area')!.offsetWidth;

        await choose('Biçim', 'HTML');
        await expect.poll(() => backend.renderExport.mock.calls.length).toBe(2);
        expect(ratio()).toBe(8);

        release();
        await expect.poll(ratio).toBe(1);
    });

    test('boşluk değişince yeniden istenmez ve çerçeve aynı kalır', async () => {
        const { backend } = await openExport();
        const before = frame();

        expect(shownOptions()).toMatchObject({
            format: 'pdf',
            margins: { top: 0, right: 0, bottom: 0, left: 0 },
        });

        await userEvent.click(button('Geniş'));
        await fill('Sol', '40{Enter}');
        await expect.poll(() => shownMargin('left')).toBeCloseTo(40 / 210, 3);
        expect(frame()).toBe(before);

        await choose('Biçim', 'HTML');
        await expect.poll(() => shownOptions().format).toBe('html');
        expect(backend.renderExport).toHaveBeenCalledTimes(2);
    });

    test('eski içerik yenisi hazır olana kadar kalır', async () => {
        const { backend, hold } = await openExport();
        const fontOf = (item: HTMLIFrameElement | null) =>
            item && /"fontPt":(\d+)/.exec(item.srcdoc)![1];
        const seen = new Set<ReturnType<typeof fontOf>>();
        const observer = new MutationObserver(() => seen.add(fontOf(frame())));

        observer.observe(document.body, { attributes: true, childList: true, subtree: true });

        const release = hold('renderExport');

        await userEvent.click(button('Yazıyı büyüt'));
        await expect.poll(() => backend.renderExport.mock.calls.length).toBe(2);
        expect(shownOptions()).toMatchObject({ fontPt: 11 });

        release();
        await expect.poll(shownOptions).toMatchObject({ fontPt: 12 });
        await userEvent.click(button('Yazıyı büyüt'));
        await expect.poll(shownOptions).toMatchObject({ fontPt: 13 });
        observer.disconnect();
        expect([...seen]).toEqual(['11', '12', '13']);
        // the page before it covers the time until the first paint
        expect(frames().map(fontOf)).toEqual(['12', '13']);
    });

    test('geç gelen eski yanıt gösterilmez', async () => {
        const { backend, hold } = await openExport();
        const release = hold('renderExport');

        await userEvent.click(button('Yazıyı büyüt'));
        await expect.poll(() => backend.renderExport.mock.calls.length).toBe(2);
        await userEvent.click(button('Yazıyı büyüt'));
        await expect.poll(shownOptions).toMatchObject({ fontPt: 13 });

        const settled = backend.renderExport.mock.settledResults;

        release();
        await expect.poll(() => settled[1]?.type).toBe('fulfilled');
        await new Promise(requestAnimationFrame);
        expect(shownOptions()).toMatchObject({ fontPt: 13 });
        expect(frames().some(({ srcdoc }) => srcdoc.includes('"fontPt":12'))).toBe(false);
    });

    test('ardışık değişikliklerde bir kez istenir', async () => {
        const { backend } = await openExport();

        for (let i = 0; i < 4; i++) {
            (button('Yazıyı büyüt').element() as HTMLElement).click();
            await nextTick();
        }

        await expect.poll(shownOptions).toMatchObject({ fontPt: 15 });
        expect(backend.renderExport).toHaveBeenCalledTimes(2);
    });

    test('uzun belgenin yalnızca başı gönderilir', async () => {
        const text = 'Hamurun işi çoğunlukla beklemek.\n\n'.repeat(10_000);
        const { backend } = await openExport(text);

        expect(backend.renderExport.mock.lastCall![0].length).toBeLessThan(50_000);
    });

    test('sayfa numarası PDF gibi metin alanının ve alt boşluğun ortasındadır', async () => {
        await openExport();
        await fill('Sol', '40{Enter}');

        const number = () => document.querySelector('.page .number');
        const range = document.createRange();

        await expect.poll(() => shownMargin('left')).toBeCloseTo(40 / 210, 3);
        range.selectNodeContents(number()!);

        const { left, top, width, height } = paper();
        const [x, y] = centerOf(range as unknown as Element);

        expect(range.toString().trim()).toBe('1');
        expect((x - left) / width).toBeCloseTo((40 + 150 / 2) / 210, 2);
        expect((y - top) / height).toBeCloseTo((297 - 10) / 297, 2);

        await userEvent.click(page.getByRole('switch', { name: 'Sayfa numarası' }));
        await expect.poll(number).toBeNull();
    });

    test('gece temasında ekran koyu, sayfa gündüz renklerindedir', async () => {
        await openExport('metin', { theme: 'dark' });

        const background = (selector: string) =>
            getComputedStyle(document.querySelector(selector)!).backgroundColor;

        expect(background('.export-screen')).toBe('rgb(23, 24, 27)');
        expect(background('.page')).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(document.querySelector('.page .number')!).color).toBe(
            'rgb(102, 108, 119)',
        );
    });
});

describe('kaydetme', () => {
    test('yolu sorar, belgenin tamamını verir ve sonucu bildirir', async () => {
        const text = `# Ekmek\n\n${'uzun metin\n\n'.repeat(5000)}`;
        const disk = await openExport(text);
        const { backend, hold } = disk;

        await fill('Sol', '40{Enter}');
        backend.pickSavePath.mockResolvedValueOnce(PDF);

        const release = hold('exportFile');

        await save();
        await expect.element(button('Hazırlanıyor')).toBeDisabled();
        await expect.poll(() => backend.exportFile.mock.calls.length).toBe(1);
        expect(backend.pickSavePath.mock.calls).toEqual([
            ['Ekşi maya ekmeği', `${FOLDER}\\`, 'pdf'],
        ]);
        expect(backend.exportFile).toHaveBeenCalledWith({
            text,
            title: 'Ekşi maya ekmeği',
            options: {
                format: 'pdf',
                ...SETTINGS.exportPdf,
                margins: { top: 20, right: 20, bottom: 20, left: 40 },
            },
            path: PDF,
        });
        expect(notice()).toBeNull();

        release();
        await expect.poll(() => notice()?.textContent).toContain('PDF kaydedildi');
        await expect.element(button('PDF olarak kaydet')).toBeEnabled();

        await userEvent.click(button('Klasörde göster'));
        expect(backend.reveal).toHaveBeenCalledExactlyOnceWith(PDF);
    });

    test('HTML kendi adıyla bildirilir', async () => {
        const { backend } = await openExport();

        await choose('Biçim', 'HTML');
        backend.pickSavePath.mockResolvedValueOnce('D:\\a.html');
        await save();

        await expect.poll(() => notice()?.textContent).toContain('HTML kaydedildi');
        expect(backend.pickSavePath.mock.lastCall).toEqual([
            'Ekşi maya ekmeği',
            `${FOLDER}\\`,
            'html',
        ]);
        expect(backend.exportFile.mock.lastCall![0].options.format).toBe('html');
    });

    test('adsız belge ilk başlığını önerir, klasörü yoktur', async () => {
        const { backend } = await openShell();

        await type('Pazar: ne alsak?{Enter}metin');
        await expect.poll(editorText).toBe('# Pazar: ne alsak?\n\nmetin');
        await type(EXPORT_KEYS);
        await expect.poll(exportScreen).not.toBeNull();
        await expect
            .poll(async () => {
                await save();

                return backend.pickSavePath.mock.lastCall;
            })
            .toEqual(['Pazar ne alsak', null, 'pdf']);
    });

    test('vazgeçince hiçbir şey üretilmez', async () => {
        const { backend } = await openExport();

        await save();

        await expect.element(button('PDF olarak kaydet')).toBeEnabled();
        expect(backend.pickSavePath).toHaveBeenCalledOnce();
        expect(backend.exportFile).not.toHaveBeenCalled();
        expect(notice()).toBeNull();
    });

    test('düğmeye basıldığı andaki metin gider', async () => {
        const { backend, hold, put } = await openExport('eski');

        backend.pickSavePath.mockResolvedValue(PDF);

        const release = hold('pickSavePath');

        await save();
        put(RECIPE, 'yeni');
        window.dispatchEvent(new Event('focus'));
        await expect.poll(editorText).toBe('yeni');
        release();

        await expect.poll(() => backend.exportFile.mock.lastCall?.[0].text).toBe('eski');
    });

    test.each([
        ['denied', 'Bu dosya başka bir programda açık olabilir. Kapatıp yeniden dene.'],
        ['notFound', 'Bu klasör bulunamadı. Başka bir yer seçip yeniden dene.'],
        ['notAllowed', 'Dosya oluşturulamadı. Yeniden dene veya başka bir yer seç.'],
    ] as const)('%s hatasında uyarır, ekran ve ayarlar durur', async (kind, text) => {
        const { backend } = await openExport();

        await fill('Sol', '40{Enter}');
        backend.pickSavePath.mockResolvedValueOnce(PDF);
        backend.exportFile.mockRejectedValueOnce(errorOf(kind));
        await save();

        await expect.poll(() => notice()?.role).toBe('alert');
        expect(notice()!.textContent).toContain(text);
        expect(boxes()).toEqual([20, 20, 20, 40]);
        await expect.element(button('PDF olarak kaydet')).toBeEnabled();
    });

    test('gösterilemeyen dosya uyarıyla söylenir', async () => {
        const { backend } = await openExport();

        backend.pickSavePath.mockResolvedValueOnce(PDF);
        backend.reveal.mockRejectedValueOnce(errorOf('notFound'));
        await save();
        await expect.poll(notice).not.toBeNull();
        await userEvent.click(button('Klasörde göster'));

        await expect
            .poll(() => notice()?.textContent)
            .toContain('Bu dosya gösterilemedi. Taşınmış veya silinmiş olabilir.');
    });

    test('üretim sürerken ekrandan çıkılabilir, sonuç editörde görünür', async () => {
        const { backend, hold } = await openExport();

        backend.pickSavePath.mockResolvedValue(PDF);

        const release = hold('exportFile');

        await save();
        await expect.poll(() => backend.exportFile.mock.calls.length).toBe(1);
        await type('{Escape}');
        await expect.poll(exportScreen).toBeNull();
        await type(EXPORT_KEYS);
        await expect.element(button('Hazırlanıyor')).toBeDisabled();
        await type('{Escape}');
        release();

        await expect.poll(() => notice()?.textContent).toContain('PDF kaydedildi');
        expect(exportScreen()).toBeNull();
        expect(backend.exportFile).toHaveBeenCalledOnce();
    });
});

describe('üretim sürerken kapatma', () => {
    const closeWhileExporting = async () => {
        const disk = await openExport();

        disk.backend.pickSavePath.mockResolvedValue(PDF);

        const release = disk.hold('exportFile');

        await save();
        await expect.poll(() => disk.backend.exportFile.mock.calls.length).toBe(1);
        await disk.backend.window.close();
        await expect.poll(() => notice()?.textContent).toContain(CLOSING);
        expect(disk.backend.window.destroy).not.toHaveBeenCalled();

        return { ...disk, release };
    };

    test('üretim bitince kapanır', async () => {
        const { backend, release } = await closeWhileExporting();

        release();

        await expect.poll(() => backend.window.destroy.mock.calls.length).toBe(1);
        expect(dialog().open).toBe(false);
    });

    test('üretim başarısızsa kapanmaz ve hatayı gösterir', async () => {
        const { backend, release } = await closeWhileExporting();

        backend.exportFile.mockRejectedValue(errorOf('denied'));
        release();

        await expect.poll(() => notice()?.role).toBe('alert');
        expect(backend.window.destroy).not.toHaveBeenCalled();
    });

    test('beklerken FreeMD ile açılan dosya kapatmayı geri çeker', async () => {
        const { backend, launch, release } = await closeWhileExporting();

        launch(OTHER);
        await expect.poll(exportScreen).toBeNull();
        await expect.poll(editorText).toBe('başka');
        expect(notice()).toBeNull();
        release();

        await expect.poll(() => notice()?.textContent).toContain('PDF kaydedildi');
        expect(backend.exportFile.mock.calls[0]![0].text).toContain('# Bir');
        expect(backend.window.destroy).not.toHaveBeenCalled();
    });

    test('beklerken yazılan metin için sorar', async () => {
        const { backend, release } = await closeWhileExporting();

        await type('{Escape}');
        await expect.poll(exportScreen).toBeNull();
        await type('a');
        release();

        await expect.poll(() => dialog().open).toBe(true);
        expect(backend.window.destroy).not.toHaveBeenCalled();
    });

    test.each([
        ['Vazgeç', () => userEvent.click(button('Vazgeç'))],
        ['Esc', () => type('{Escape}')],
    ])('%s bekleyen kapatmayı da geri çeker', async (_name, answer) => {
        const { backend, fileAt, release } = await closeWhileExporting();

        await type('{Escape}');
        await expect.poll(exportScreen).toBeNull();
        await type('a');
        await backend.window.close();
        await expect.poll(() => dialog().open).toBe(true);
        await answer();
        await expect.poll(() => dialog().open).toBe(false);
        expect(notice()).toBeNull();

        await type('{Control>}s{/Control}');
        await expect.poll(() => fileAt(RECIPE)!.text).toBe('# aBir\n\nmetin');
        release();

        await expect.poll(() => notice()?.textContent).toContain('PDF kaydedildi');
        await type(EXPORT_KEYS);
        await expect.element(button('PDF olarak kaydet')).toBeEnabled();
        expect(backend.window.destroy).not.toHaveBeenCalled();
    });

    describe('kaydedilmemiş metin varken', () => {
        const askWhileExporting = async () => {
            const disk = await openShell({ files: { [OTHER]: 'başka' } });

            await type('Taslak');
            await expect.poll(() => disk.copies.size, { timeout: 4000 }).toBe(1);
            await type(EXPORT_KEYS);
            await expect.poll(frame).not.toBeNull();
            disk.backend.pickSavePath.mockResolvedValue(PDF);

            const release = disk.hold('exportFile');

            await save();
            await expect.poll(() => disk.backend.exportFile.mock.calls.length).toBe(1);
            await disk.backend.window.close();
            await expect.poll(() => dialog().open).toBe(true);

            return { ...disk, release };
        };

        const discard = async () => {
            await userEvent.click(button('Kaydetme'));
            await expect.poll(() => notice()?.textContent).toContain(CLOSING);
        };

        test('Kaydetme üretim bitince kapatır ve kopyayı siler', async () => {
            const { backend, copies, release } = await askWhileExporting();

            await discard();
            expect(copies.size).toBe(1);
            release();

            await expect.poll(() => backend.window.destroy.mock.calls.length).toBe(1);
            expect(copies.size).toBe(0);
        });

        test('üretim başarısızsa Kaydetme metni ve kopyayı silmez', async () => {
            const { backend, copies, release } = await askWhileExporting();

            await discard();
            backend.exportFile.mockRejectedValue(errorOf('denied'));
            release();

            await expect.poll(() => notice()?.role).toBe('alert');
            await expect.element(button('PDF olarak kaydet')).toBeEnabled();
            expect(editorText()).toBe('# Taslak');
            expect(copies.size).toBe(1);
            expect(backend.window.destroy).not.toHaveBeenCalled();
        });

        test('beklerken açılan dosya Kaydetme cevabını da geri çeker', async () => {
            const { backend, copies, launch, release } = await askWhileExporting();

            await discard();
            launch(OTHER);
            await expect.poll(editorText).toBe('başka');
            release();

            await expect.poll(() => notice()?.textContent).toContain('PDF kaydedildi');
            await type(EXPORT_KEYS);
            await expect.element(button('PDF olarak kaydet')).toBeEnabled();
            expect(copies.size).toBe(1);
            expect(backend.window.destroy).not.toHaveBeenCalled();
        });

        test('Kaydetme dedikten sonra yazılan metin için yeniden sorar', async () => {
            const { backend, copies, release } = await askWhileExporting();

            await discard();
            await type('{Escape}');
            await expect.poll(exportScreen).toBeNull();
            await type(' iki');
            release();

            await expect.poll(() => dialog().open).toBe(true);
            expect(editorText()).toBe('# Taslak iki');
            expect(copies.size).toBe(1);
            expect(backend.window.destroy).not.toHaveBeenCalled();
        });

        test('ikinci soruda Kaydet seçilince ilk cevap metni silmez', async () => {
            const { backend, copies, fileAt, hold, release } = await askWhileExporting();

            await discard();
            await backend.window.close();
            await expect.poll(() => dialog().open).toBe(true);
            backend.pickSavePath.mockResolvedValue(NOTE);

            const releaseDialog = hold('pickSavePath');

            await userEvent.click(button('Kaydet'));
            await expect.poll(() => backend.pickSavePath.mock.calls.length).toBe(2);
            release();
            await expect.element(button('PDF olarak kaydet')).toBeEnabled();
            expect(copies.size).toBe(1);
            expect(backend.window.destroy).not.toHaveBeenCalled();

            releaseDialog();
            await expect.poll(() => backend.window.destroy.mock.calls.length).toBe(1);
            expect(fileAt(NOTE)!.text).toBe('# Taslak');
        });
    });
});

describe('ekrana giriş ve çıkış', () => {
    test('editör, imleç, kaydırma ve geri alma yerinde kalır', async () => {
        const text = Array.from({ length: 200 }, (_, i) => `satır ${i}`).join('\n\n');

        await openNote(text);
        await type('a');
        editor().dispatch({ selection: { anchor: 900 }, scrollIntoView: true });

        const dom = editor().dom;
        const place = cursor();
        const scrollTop = () => editor().scrollDOM.scrollTop;

        await expect.poll(scrollTop).toBeGreaterThan(100);

        const scrolled = scrollTop();

        await type(EXPORT_KEYS);
        await expect.poll(exportScreen).not.toBeNull();
        expect(editor().hasFocus).toBe(false);
        await userEvent.click(button('Editöre dön'));

        await expect.poll(() => editor().hasFocus).toBe(true);
        expect(exportScreen()).toBeNull();
        expect(editor().dom).toBe(dom);
        expect(cursor()).toBe(place);
        expect(scrollTop()).toBe(scrolled);

        undo(editor());
        expect(editorText()).toBe(text);
    });

    test('Esc ve Ctrl+E geri döner', async () => {
        await openExport();

        for (const keys of ['{Escape}', EXPORT_KEYS]) {
            await type(keys);
            await expect.poll(exportScreen).toBeNull();
            expect(screenOf()).toBe('editor');
            await expect.poll(() => editor().hasFocus).toBe(true);
            await type(EXPORT_KEYS);
            await expect.poll(exportScreen).not.toBeNull();
        }
    });

    test('dosya menüsünden de açılır', async () => {
        await openNote();
        await userEvent.click(fileButton());
        await userEvent.click(menuItems().at(-1)!);

        await expect.poll(exportScreen).not.toBeNull();
        await expect.poll(() => exportScreen()!.contains(document.activeElement)).toBe(true);
    });

    test('Ctrl+S belgeyi kaydeder, kenar çubuğu ve yeni belge kısayolları çalışmaz', async () => {
        const { fileAt } = await openNote('metin');

        await type(`a${EXPORT_KEYS}`);
        await expect.poll(exportScreen).not.toBeNull();
        await type('{Control>}s{/Control}{Control>}\\{/Control}{Control>}n{/Control}');

        await expect.poll(() => fileAt(NOTE)!.text).toBe('ametin');
        expect(sideBar()).not.toBeNull();
        expect(editorText()).toBe('ametin');
        expect(exportScreen()).not.toBeNull();
    });

    test('Tab yalnızca bu ekranda gezer', async () => {
        await openExport();

        const focused = () => document.activeElement as HTMLElement;
        const walk = async (keys: string, last: Element) => {
            const seen: string[] = [];

            // going on after the last one would leave the frame of the test
            while (focused() !== last) {
                await type(keys);
                expect(exportScreen()!.contains(focused())).toBe(true);
                seen.push(
                    focused().ariaLabel ?? focused().closest('label, button')!.textContent.trim(),
                );
            }

            return seen;
        };

        expect(await walk('{Tab}', saveButton().element())).toEqual([
            'Dar',
            'Normal',
            'Geniş',
            'A4',
            'Dikey',
            'Yazıyı küçült',
            'Yazıyı büyüt',
            'Sayfa numarası',
            'PDF olarak kaydet',
        ]);

        (radio('Biçim', 'PDF').element() as HTMLElement).focus();
        await walk('{Shift>}{Tab}{/Shift}', button('Editöre dön').element());
        expect(document.querySelector<HTMLElement>('.shell')!.inert).toBe(true);
    });

    test('FreeMD ile açılan dosya editörde görünür, girilen boşluk kalır', async () => {
        const { launch } = await openExport();

        await fill('Sol', '33');
        launch(OTHER);
        await expect.poll(exportScreen).toBeNull();
        await expect.poll(editorText).toBe('başka');
        expect(editor().hasFocus).toBe(true);

        await type(EXPORT_KEYS);
        await expect.poll(exportScreen).not.toBeNull();
        expect(boxes()).toEqual([20, 20, 20, 33]);
    });

    test('kapatma sorusu bu ekranda da açılır, vazgeçince burada kalınır', async () => {
        const { backend } = await openNote('metin');

        await type(`a${EXPORT_KEYS}`);
        await expect.poll(exportScreen).not.toBeNull();
        await backend.window.close();
        await expect.poll(() => dialog().open).toBe(true);
        await expect.element(button('Kaydet')).toBeVisible();
        await type('{Escape}');

        await expect.poll(() => dialog().open).toBe(false);
        expect(exportScreen()).not.toBeNull();
        expect(exportScreen()!.contains(document.activeElement)).toBe(true);
    });

    test('başlıkta belge adı, sürükleme alanı ve pencere düğmeleri vardır', async () => {
        const { backend } = await openExport();

        expect(document.elementFromPoint(600, 22)!.textContent).toBe('Ekşi maya ekmeği.md');
        expect(document.elementFromPoint(600, 22)!.hasAttribute('data-tauri-drag-region')).toBe(
            true,
        );
        await userEvent.click(
            page
                .elementLocator(exportScreen()!)
                .getByRole('button', { name: 'Simge durumuna küçült' }),
        );
        expect(backend.window.minimize).toHaveBeenCalledOnce();
    });
});

describe('dar pencere', () => {
    test.each([
        [700, 800],
        [400, 480],
    ])('%i x %i: ayarlar önizlemenin altındadır ve her şeye ulaşılır', async (width, height) => {
        await page.viewport(width, height);
        await openExport();

        const settings = document.querySelector('aside')!.getBoundingClientRect();

        expect(settings.top).toBeGreaterThanOrEqual(paper().bottom);
        expect(document.documentElement.scrollWidth).toBe(width);
        expect(paper().left).toBeGreaterThan(0);
        expect(paper().right).toBeLessThan(width);

        for (const control of exportScreen()!.querySelectorAll('button, input')) {
            control.scrollIntoView();

            const { left, right, top, bottom } = control.getBoundingClientRect();

            expect(left).toBeGreaterThanOrEqual(0);
            expect(right).toBeLessThanOrEqual(width);
            expect(top).toBeGreaterThanOrEqual(0);
            expect(bottom).toBeLessThanOrEqual(height);
        }
    });

    test('kısa geniş pencerede de sayfa ve kutular sığar', async () => {
        await page.viewport(900, 480);
        await openExport();

        expect(box('Üst').getBoundingClientRect().top).toBeGreaterThanOrEqual(44);
        expect(box('Alt').getBoundingClientRect().bottom).toBeLessThanOrEqual(480);
    });
});
