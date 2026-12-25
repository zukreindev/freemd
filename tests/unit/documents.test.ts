import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { computed, reactive } from 'vue';
import type { RecoveryDoc } from '~/utils/backend';
import { createDocuments, createDocumentsState, isDirty } from '~/utils/documents';
import type { Documents, DocumentsState } from '~/utils/documents';
import { createDisk, errorOf, SETTINGS } from '../disk';

const NOTE = 'C:\\Notlar\\Not.md';
const OTHER = 'C:\\Notlar\\Başka.md';
const THIRD = 'C:\\Notlar\\Üçüncü.md';
const CONFLICT = {
    tone: 'info',
    text: 'Bu dosya dışarıda değişti',
    actions: [
        { label: 'Diskteki hali yükle', run: expect.any(Function) },
        { label: 'Benimkini koru', run: expect.any(Function) },
    ],
};
const NOT_WRITABLE =
    'Bu dosyaya yazılamıyor. Salt okunur veya başka bir programda açık olabilir. Farklı kaydedebilirsin.';
const NOT_FOUND = 'Bu dosya bulunamadı. Taşınmış veya silinmiş olabilir.';
const MISSING = {
    tone: 'info',
    text: 'Bu dosya diskte bulunamadı. Kaydedersen yeniden oluşturulur.',
    actions: [],
};
const RECOVERED = {
    tone: 'info',
    text: 'Kaydedilmemiş metin geri getirildi. Kenar çubuğundaki Dosyalar listesinde duruyor.',
    actions: [],
};

const setup = (state?: DocumentsState) => {
    const disk = createDisk();

    return { ...disk, documents: createDocuments(disk.backend, state) };
};

const currentOf = (documents: Documents) =>
    documents.docs.find(({ id }) => id === documents.currentId)!;

const docAt = (documents: Documents, path: string) =>
    documents.docs.find((doc) => doc.path === path)!;

const namesOf = (documents: Documents) => documents.docs.map(({ name }) => name);

const openNote = async (text = 'a', style = {}) => {
    const context = setup();

    context.put(NOTE, text, style);
    await context.documents.open(NOTE);

    return { ...context, doc: currentOf(context.documents) };
};

const openEdited = async (edited = 'b') => {
    const context = await openNote();

    context.documents.setText(context.doc.id, edited);

    return context;
};

const openConflict = async () => {
    const context = await openEdited();

    context.put(NOTE, 'c');
    await context.documents.checkDisk();

    return context;
};

const copyOf = (fields: Partial<RecoveryDoc> = {}): RecoveryDoc => ({
    id: 'kopya-1',
    path: NOTE,
    name: 'Not.md',
    text: 'b',
    eol: 'lf',
    bom: false,
    version: 'lf false a',
    ...fields,
});

const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

describe('açma', () => {
    test('yeni belge boş, adsız ve temizdir', () => {
        const { documents } = setup();

        documents.create();

        const doc = currentOf(documents);

        expect(doc).toMatchObject({ path: null, name: 'Adsız', text: '', version: null });
        expect(doc.id).toMatch(/^[\da-f-]{36}$/);
        expect(isDirty(doc)).toBe(false);
    });

    test('dosya olduğu gibi açılır ve gösterilir', async () => {
        const { documents } = await openNote('a\nb\n', { eol: 'crlf', bom: true });

        expect(currentOf(documents)).toMatchObject({
            path: NOTE,
            name: 'Not.md',
            text: 'a\nb\n',
            saved: 'a\nb\n',
            eol: 'crlf',
            bom: true,
            conflict: false,
            missing: false,
        });
        expect(isDirty(currentOf(documents))).toBe(false);
    });

    test('aynı dosya tek belgedir, yolu nasıl yazılırsa yazılsın', async () => {
        const { documents, put, doc } = await openNote();

        put(OTHER, 'x');
        await documents.open(OTHER);
        await documents.open('C:\\Notlar\\NOT.md');

        expect(namesOf(documents)).toEqual(['Not.md', 'Başka.md']);
        expect(documents.currentId).toBe(doc.id);
    });

    test('aynı anda iki kez açılan dosya tek belge olur', async () => {
        const { documents, put } = setup();

        put(NOTE, 'a');
        await Promise.all([documents.open(NOTE), documents.open('C:\\Notlar\\NOT.md')]);

        expect(namesOf(documents)).toEqual(['Not.md']);
        expect(currentOf(documents).path).toBe(NOTE);
    });

    test('dokunulmamış boş belge dosya açılınca listeden çıkar', async () => {
        const { documents, put } = setup();

        put(NOTE, 'a');
        documents.create();
        await documents.open(NOTE);

        expect(namesOf(documents)).toEqual(['Not.md']);
    });

    test('dokunulmamış boş belge başka açık belgeye geçince listeden çıkar', async () => {
        const { documents, doc } = await openNote();

        documents.create();
        documents.currentId = doc.id;

        expect(namesOf(documents)).toEqual(['Not.md']);
    });

    test('yazılmış adsız belge dosya açılınca listede kalır', async () => {
        const { documents, put } = setup();

        put(NOTE, 'a');
        documents.create();
        documents.setText(documents.currentId, 'taslak');
        await documents.open(NOTE);

        expect(namesOf(documents)).toEqual(['Adsız', 'Not.md']);
        expect(currentOf(documents).name).toBe('Not.md');
    });

    test('açık belgeye dönmek yazılanı korur ve diski okumaz', async () => {
        const { documents, put, remove, doc } = await openEdited();

        put(OTHER, 'x');
        await documents.open(OTHER);
        remove(NOTE);
        await documents.open(NOTE);

        expect(documents.currentId).toBe(doc.id);
        expect(doc.text).toBe('b');
        expect(documents.notice).toBeNull();
    });

    test.each<[AppError, string]>([
        [errorOf('notFound'), NOT_FOUND],
        [errorOf('notUtf8'), 'Bu dosya UTF-8 değil, bozulmaması için açılmadı.'],
        [
            errorOf('denied'),
            'Bu dosya okunamıyor. Başka bir programda açıksa kapatıp yeniden dene.',
        ],
        [errorOf('notAllowed'), 'Bu dosya açılamadı. Dosya aç penceresinden seçerek yeniden dene.'],
        [
            { kind: 'other', message: 'Aygıt hatası. (1117)' },
            'Bu dosya açılamadı. Dosya aç penceresinden seçerek yeniden dene. Aygıt hatası. (1117)',
        ],
    ])('açılamayan dosya belgeyi değiştirmez, nedenini söyler: %o', async (error, text) => {
        const { documents, backend, doc } = await openEdited();

        backend.readFile.mockRejectedValueOnce(error);
        await documents.open(OTHER);

        expect(namesOf(documents)).toEqual(['Not.md']);
        expect(documents.currentId).toBe(doc.id);
        expect(doc.text).toBe('b');
        expect(documents.notice).toEqual({ tone: 'error', text, actions: [] });
    });

    test.each<[string, (context: ReturnType<typeof setup>) => unknown]>([
        ['yeni belge', ({ documents }) => documents.create()],
        ['açılan dosya', ({ documents }) => documents.open(THIRD)],
        [
            'seçilen dosya',
            ({ documents, backend, read }) => {
                backend.pickFile.mockResolvedValueOnce(read(THIRD));

                return documents.openPicked();
            },
        ],
    ])('eski hata satırı belgeye dönünce geri gelmez: %s', async (_name, act) => {
        const context = await openNote();
        const { documents, put, doc } = context;

        put(THIRD, 'x');
        await documents.open(OTHER);
        expect(documents.notice?.text).toBe(NOT_FOUND);

        await act(context);
        expect(documents.notice).toBeNull();

        documents.currentId = doc.id;
        expect(documents.notice).toBeNull();
    });

    test('pencereden seçilen dosya açılır, vazgeçmek bir şey değiştirmez', async () => {
        const { documents, backend, put, read, doc } = await openNote();

        await documents.openPicked();
        expect(documents.currentId).toBe(doc.id);

        put(OTHER, 'x');
        backend.pickFile.mockResolvedValueOnce(read(OTHER));
        await documents.openPicked();
        expect(currentOf(documents)).toMatchObject({ path: OTHER, text: 'x', saved: 'x' });

        backend.pickFile.mockResolvedValueOnce(read(NOTE));
        await documents.openPicked();
        expect(documents.currentId).toBe(doc.id);
        expect(documents.docs).toHaveLength(2);
    });

    test('pencereden seçilen dosya açılamazsa nedeni söylenir', async () => {
        const { documents, backend, doc } = await openNote();

        backend.pickFile.mockRejectedValueOnce(errorOf('notUtf8'));
        await documents.openPicked();

        expect(documents.currentId).toBe(doc.id);
        expect(documents.notice).toMatchObject({
            tone: 'error',
            text: 'Bu dosya UTF-8 değil, bozulmaması için açılmadı.',
        });
    });
});

describe('kaydetme', () => {
    test('değişmemiş belge diske yazılmaz', async () => {
        const { documents, backend, doc } = await openNote();

        expect(await documents.save(doc.id)).toBe(true);
        expect(backend.saveFile).not.toHaveBeenCalled();
    });

    test('dokunulmamış adsız belge pencere açmaz', async () => {
        const { documents, backend } = setup();

        documents.create();

        expect(await documents.save(documents.currentId)).toBe(true);
        expect(backend.pickSavePath).not.toHaveBeenCalled();
    });

    test('dosyanın biçimiyle ve bilinen sürümüyle yazılır', async () => {
        const { documents, backend, fileAt, doc } = await openNote('a', {
            eol: 'crlf',
            bom: true,
        });

        documents.setText(doc.id, 'b');

        expect(isDirty(doc)).toBe(true);
        expect(await documents.save(doc.id)).toBe(true);
        expect(backend.saveFile).toHaveBeenCalledExactlyOnceWith({
            path: NOTE,
            text: 'b',
            eol: 'crlf',
            bom: true,
            expected: 'crlf true a',
        });
        expect(fileAt(NOTE)).toEqual({ path: NOTE, text: 'b', eol: 'crlf', bom: true });
        expect(doc).toMatchObject({ saved: 'b', version: 'crlf true b' });
        expect(isDirty(doc)).toBe(false);
    });

    test('kaydetme sürerken yazılan metin kaybolmaz', async () => {
        const { documents, hold, doc } = await openNote('');

        documents.setText(doc.id, 'x');
        await documents.save(doc.id);

        const release = hold('saveFile');

        documents.setText(doc.id, 'a');

        const saving = documents.save(doc.id);

        documents.setText(doc.id, 'b');
        release();

        expect(await saving).toBe(true);
        expect(doc).toMatchObject({ text: 'b', saved: 'a' });
        expect(isDirty(doc)).toBe(true);
    });

    test('ikinci kaydetme birinciyi bekler, sonra yeni metni yazar', async () => {
        const { documents, backend, hold, fileAt, doc } = await openEdited();
        const release = hold('saveFile');
        const first = documents.save(doc.id);

        documents.setText(doc.id, 'c');

        const second = documents.save(doc.id);

        await pass();
        expect(backend.saveFile).toHaveBeenCalledTimes(1);

        release();
        expect(await Promise.all([first, second])).toEqual([true, true]);
        expect(backend.saveFile.mock.calls.map(([{ text, expected }]) => [text, expected])).toEqual(
            [
                ['b', 'lf false a'],
                ['c', 'lf false b'],
            ],
        );
        expect(fileAt(NOTE)!.text).toBe('c');
        expect(isDirty(doc)).toBe(false);
    });

    test.each<[AppError, string]>([
        [errorOf('denied'), NOT_WRITABLE],
        [errorOf('notFound'), 'Bu dosyanın klasörü bulunamadı. Farklı kaydedebilirsin.'],
        [
            { kind: 'other', message: 'Diskte yer yok. (112)' },
            'Bu dosya kaydedilemedi. Farklı kaydedebilirsin. Diskte yer yok. (112)',
        ],
    ])('hatada metin durur ve ne yapılabileceği söylenir: %o', async (error, text) => {
        const { documents, backend, doc } = await openEdited();

        backend.saveFile.mockRejectedValueOnce(error);

        expect(await documents.save(doc.id)).toBe(false);
        expect(doc).toMatchObject({ text: 'b', saved: 'a', conflict: false, missing: false });
        expect(isDirty(doc)).toBe(true);
        expect(documents.notice).toEqual({ tone: 'error', text, actions: [] });

        expect(await documents.save(doc.id)).toBe(true);
        expect(documents.notice).toBeNull();
    });

    test('kaydetme hatası yalnızca kendi belgesinde görünür', async () => {
        const { documents, backend, put, doc } = await openEdited();

        put(OTHER, 'x');
        await documents.open(OTHER);

        const otherId = documents.currentId;

        backend.saveFile.mockRejectedValueOnce(errorOf('denied'));
        await documents.save(doc.id);
        expect(documents.notice).toBeNull();

        documents.currentId = doc.id;
        expect(documents.notice?.text).toBe(NOT_WRITABLE);

        documents.currentId = otherId;
        expect(documents.notice).toBeNull();
    });
});

describe('farklı kaydetme', () => {
    test('adsız belgede kaydetmek yeri sorar', async () => {
        const { documents, backend, fileAt } = setup();

        documents.create();

        const doc = currentOf(documents);

        documents.setText(doc.id, 'taslak');
        backend.pickSavePath.mockResolvedValueOnce(NOTE);

        expect(await documents.save(doc.id)).toBe(true);
        expect(backend.pickSavePath).toHaveBeenCalledExactlyOnceWith('Adsız.md', null, 'md');
        expect(fileAt(NOTE)!.text).toBe('taslak');
        expect(doc).toMatchObject({
            path: NOTE,
            name: 'Not.md',
            saved: 'taslak',
            version: 'lf false taslak',
        });
        expect(isDirty(doc)).toBe(false);
    });

    test.each([
        ['giriş\n\n## Pazar: ne alsak?\n\n# Son', 'Pazar ne alsak.md'],
        ['# README.md', 'README.md'],
        ['# ???', 'Adsız.md'],
    ])('adsız belge ilk başlığını önerir: %j', async (text, name) => {
        const { documents, backend } = setup();

        documents.create();
        documents.setText(documents.currentId, text);
        await documents.save(documents.currentId);
        await documents.saveAs(documents.currentId);

        expect(backend.pickSavePath.mock.calls).toEqual([
            [name, null, 'md'],
            [name, null, 'md'],
        ]);
    });

    test('vazgeçmek hiçbir şey yazmaz', async () => {
        const { documents, backend } = setup();

        documents.create();
        documents.setText(documents.currentId, 'taslak');

        expect(await documents.save(documents.currentId)).toBe(false);
        expect(backend.saveFile).not.toHaveBeenCalled();
        expect(currentOf(documents)).toMatchObject({ path: null, text: 'taslak' });
        expect(documents.notice).toBeNull();
    });

    test('belge yeni yola geçer, eski dosya olduğu gibi kalır', async () => {
        const { documents, backend, fileAt, doc } = await openNote('a', {
            eol: 'crlf',
            bom: true,
        });
        const { id } = doc;

        documents.setText(id, 'b');
        backend.pickSavePath.mockResolvedValueOnce(OTHER);

        expect(await documents.saveAs(id)).toBe(true);
        expect(backend.pickSavePath).toHaveBeenCalledExactlyOnceWith(
            'Not.md',
            'C:\\Notlar\\',
            'md',
        );
        expect(fileAt(NOTE)!.text).toBe('a');
        expect(fileAt(OTHER)).toEqual({ path: OTHER, text: 'b', eol: 'crlf', bom: true });
        expect(doc).toMatchObject({
            id,
            path: OTHER,
            name: 'Başka.md',
            saved: 'b',
            version: 'crlf true b',
        });
    });

    test('yazılamayan belge başka yere kaydedilince hata satırı kalkar', async () => {
        const { documents, backend, doc } = await openEdited();

        backend.saveFile.mockRejectedValueOnce(errorOf('denied'));
        await documents.save(doc.id);
        expect(documents.notice?.text).toBe(NOT_WRITABLE);

        backend.pickSavePath.mockResolvedValueOnce(OTHER);
        expect(await documents.saveAs(doc.id)).toBe(true);
        expect(documents.notice).toBeNull();
    });

    test('pencerede onaylanan dosyanın üstüne yazılır', async () => {
        const { documents, backend, put, fileAt, doc } = await openEdited();

        put(OTHER, 'eski');
        backend.pickSavePath.mockResolvedValueOnce(OTHER);

        expect(await documents.saveAs(doc.id)).toBe(true);
        expect(backend.saveFile.mock.lastCall![0].expected).toBeNull();
        expect(fileAt(OTHER)!.text).toBe('b');
    });

    test.each([
        ['Sürüm 1.2', 'Sürüm 1.2.md'],
        ['Not.md', 'Not.md'],
        ['LİSTE.MARKDOWN', 'LİSTE.MARKDOWN'],
    ])('önerilen ad Markdown uzantısı alır: %s', async (name, suggested) => {
        const { documents, backend, copies } = setup();

        copies.set('kopya-1', copyOf({ path: null, name }));
        await documents.restore(SETTINGS, []);
        await documents.saveAs('kopya-1');

        expect(backend.pickSavePath).toHaveBeenCalledExactlyOnceWith(suggested, null, 'md');
    });

    test('seçilen dosya temiz açıksa o belge listeden çıkar', async () => {
        const { documents, backend, put, doc } = await openEdited();

        put(OTHER, 'x');
        await documents.open(OTHER);
        backend.pickSavePath.mockResolvedValueOnce(OTHER);

        expect(await documents.saveAs(doc.id)).toBe(true);
        expect(namesOf(documents)).toEqual(['Başka.md']);
        expect(currentOf(documents)).toMatchObject({ id: doc.id, text: 'b' });
    });

    test('yazılamazsa temiz açık belge listede kalır', async () => {
        const { documents, backend, put, doc } = await openEdited();

        put(OTHER, 'x');
        await documents.open(OTHER);
        documents.currentId = doc.id;
        backend.pickSavePath.mockResolvedValueOnce(OTHER);
        backend.saveFile.mockRejectedValueOnce(errorOf('denied'));

        expect(await documents.saveAs(doc.id)).toBe(false);
        expect(namesOf(documents)).toEqual(['Not.md', 'Başka.md']);
        expect(doc).toMatchObject({ path: NOTE, saved: 'a', text: 'b' });
        expect(documents.notice).toMatchObject({ tone: 'error', text: NOT_WRITABLE });
    });

    test('seçilen dosya kaydedilmemiş açıksa hiçbir şey yazılmaz', async () => {
        const { documents, backend, put, fileAt, doc } = await openEdited();

        put(OTHER, 'x');
        await documents.open(OTHER);
        documents.setText(documents.currentId, 'y');
        documents.currentId = doc.id;
        backend.pickSavePath.mockResolvedValueOnce(OTHER);

        expect(await documents.saveAs(doc.id)).toBe(false);
        expect(backend.saveFile).not.toHaveBeenCalled();
        expect(fileAt(OTHER)!.text).toBe('x');
        expect(documents.docs.map(({ path, text }) => [path, text])).toEqual([
            [NOTE, 'b'],
            [OTHER, 'y'],
        ]);
        expect(documents.notice).toEqual({
            tone: 'error',
            text: 'Bu dosya şu an açık ve kaydedilmemiş değişiklikleri var. Başka bir ad seç.',
            actions: [],
        });
    });

    test('pencere açıkken gelen dosya boş belgenin yerini alınca o dosya açık kalır', async () => {
        const { documents, backend, put, hold } = setup();

        put(NOTE, 'a');
        documents.create();

        const release = hold('pickSavePath');
        const saving = documents.saveAs(documents.currentId);

        await documents.open(NOTE);
        backend.pickSavePath.mockResolvedValue(NOTE);
        release();
        await saving;

        expect(namesOf(documents)).toEqual(['Not.md']);
        expect(currentOf(documents).path).toBe(NOTE);
    });

    test('seçilen dosyada yazma sürerken yapılan düzenleme kaybolmaz', async () => {
        const { documents, backend, put, hold, fileAt, doc } = await openEdited();

        put(OTHER, 'x');
        await documents.open(OTHER);

        const other = currentOf(documents);
        const release = hold('saveFile');

        backend.pickSavePath.mockResolvedValueOnce(OTHER);

        const saving = documents.saveAs(doc.id);

        await pass();
        documents.setText(other.id, 'xy');
        release();

        expect(await saving).toBe(true);
        expect(documents.docs.map(({ text }) => text)).toEqual(['b', 'xy']);
        expect(await documents.save(other.id)).toBe(false);
        expect(other.conflict).toBe(true);
        expect(fileAt(OTHER)!.text).toBe('b');
    });

    test('çakışan belge başka yere kaydedilince çakışma biter', async () => {
        const { documents, backend, fileAt, doc } = await openConflict();

        backend.pickSavePath.mockResolvedValueOnce(OTHER);

        expect(await documents.saveAs(doc.id)).toBe(true);
        expect(doc).toMatchObject({ path: OTHER, conflict: false });
        expect(documents.notice).toBeNull();
        expect(fileAt(NOTE)!.text).toBe('c');
    });
});

describe('dışarıda değişen dosya', () => {
    test('temiz belge sessizce yenilenir', async () => {
        const { documents, put, doc } = await openNote();

        put(NOTE, 'c', { eol: 'crlf', bom: true });
        await documents.checkDisk();

        expect(doc).toMatchObject({
            text: 'c',
            saved: 'c',
            eol: 'crlf',
            bom: true,
            version: 'crlf true c',
            conflict: false,
        });
        expect(documents.notice).toBeNull();
    });

    test('değişmeyen dosya yeniden okunmaz', async () => {
        const { documents, backend, doc } = await openEdited();

        await documents.checkDisk();

        expect(backend.fileVersion).toHaveBeenCalledExactlyOnceWith(NOTE);
        expect(backend.readFile).toHaveBeenCalledTimes(1);
        expect(doc).toMatchObject({ text: 'b', conflict: false });
    });

    test('kirli belge çakışır ve seçim yapılmadan üstüne yazılmaz', async () => {
        const { documents, backend, fileAt, doc } = await openConflict();

        expect(doc).toMatchObject({ text: 'b', conflict: true, missing: false });
        expect(documents.notice).toEqual(CONFLICT);

        expect(await documents.save(doc.id)).toBe(false);
        expect(backend.saveFile).not.toHaveBeenCalled();
        expect(fileAt(NOTE)!.text).toBe('c');
        expect(documents.notice).toEqual(CONFLICT);
    });

    test('denetim sürerken yazılan metin yenilenmeyle silinmez', async () => {
        const { documents, put, hold, doc } = await openNote();
        const release = hold('readFile');

        put(NOTE, 'c');

        const checking = documents.checkDisk();

        await pass();
        documents.setText(doc.id, 'b');
        release();
        await checking;

        expect(doc).toMatchObject({ text: 'b', conflict: true });
        expect(isDirty(doc)).toBe(true);
    });

    test('kaydederken görülen değişiklik hata değil çakışmadır', async () => {
        const { documents, put, fileAt, doc } = await openEdited();

        put(NOTE, 'c');

        expect(await documents.save(doc.id)).toBe(false);
        expect(doc).toMatchObject({ text: 'b', conflict: true });
        expect(documents.notice).toEqual(CONFLICT);
        expect(fileAt(NOTE)!.text).toBe('c');
    });

    test('kaydederken değiştiği görülen dosya o an kilitliyse de çakışma görülür', async () => {
        const { documents, backend, put, doc } = await openEdited();

        put(NOTE, 'c');
        backend.fileVersion.mockRejectedValueOnce(errorOf('denied'));

        expect(await documents.save(doc.id)).toBe(false);
        expect(doc).toMatchObject({ text: 'b', conflict: true });
        expect(documents.notice).toEqual(CONFLICT);
    });

    test('değişen dosya okunamasa da çakışma görülür', async () => {
        const { documents, backend, put, doc } = await openEdited();

        put(NOTE, 'c');
        backend.readFile.mockRejectedValue(errorOf('notUtf8'));
        await documents.checkDisk();

        expect(doc).toMatchObject({ text: 'b', conflict: true });
        expect(documents.notice).toEqual(CONFLICT);

        await documents.resolve(doc.id, 'mine');
        expect(await documents.save(doc.id)).toBe(true);
    });

    test('disktekiyle aynı metin çakışma değildir', async () => {
        const { documents, put, doc } = await openEdited();

        put(NOTE, 'b', { eol: 'crlf' });

        expect(await documents.save(doc.id)).toBe(true);
        expect(doc).toMatchObject({ conflict: false, eol: 'crlf', version: 'crlf false b' });
        expect(isDirty(doc)).toBe(false);
    });

    test('dosya eski haline dönünce çakışma kalkar', async () => {
        const { documents, put, fileAt, doc } = await openConflict();

        put(NOTE, 'a');
        await documents.checkDisk();

        expect(doc).toMatchObject({ text: 'b', saved: 'a', conflict: false });
        expect(documents.notice).toBeNull();
        expect(await documents.save(doc.id)).toBe(true);
        expect(fileAt(NOTE)!.text).toBe('b');
    });

    test('benimkini koru diskin yeni sürümüyle yazar', async () => {
        const { documents, backend, put, fileAt, doc } = await openConflict();

        put(NOTE, 'd');
        await documents.resolve(doc.id, 'mine');

        expect(documents.notice).toBeNull();
        expect(doc).toMatchObject({ text: 'b', conflict: false });
        expect(isDirty(doc)).toBe(true);

        expect(await documents.save(doc.id)).toBe(true);
        expect(backend.saveFile.mock.lastCall![0].expected).toBe('lf false d');
        expect(fileAt(NOTE)!.text).toBe('b');
    });

    test('benimkini koru sonrasındaki değişiklik yine yakalanır', async () => {
        const { documents, put, fileAt, doc } = await openConflict();

        await documents.resolve(doc.id, 'mine');
        put(NOTE, 'd');

        expect(await documents.save(doc.id)).toBe(false);
        expect(doc.conflict).toBe(true);
        expect(fileAt(NOTE)!.text).toBe('d');
    });

    test('diskteki hali yükle metni diskten alır', async () => {
        const { documents, put, doc } = await openConflict();

        put(NOTE, 'd');
        await documents.resolve(doc.id, 'disk');

        expect(doc).toMatchObject({ text: 'd', saved: 'd', version: 'lf false d' });
        expect(isDirty(doc)).toBe(false);
        expect(documents.notice).toBeNull();
    });

    test.each([
        ['Diskteki hali yükle', 'c'],
        ['Benimkini koru', 'b'],
    ])('uyarıdaki düğme çalışır: %s', async (label, text) => {
        const { documents, doc } = await openConflict();

        documents.notice!.actions.find((action) => action.label === label)!.run();
        await pass();

        expect(doc).toMatchObject({ text, conflict: false });
        expect(documents.notice).toBeNull();
    });

    test('ikinci tıklama sonradan yazılanı silmez', async () => {
        const { documents, doc } = await openConflict();
        const [load] = documents.notice!.actions;

        load!.run();
        await pass();
        documents.setText(doc.id, 'yeni');
        load!.run();
        await pass();

        expect(doc.text).toBe('yeni');
    });

    test('seçimden sonra yazılan metin silinmez, soru kalır', async () => {
        const { documents, hold, doc } = await openConflict();
        const release = hold('fileVersion');
        const checking = documents.checkDisk();
        const loading = documents.resolve(doc.id, 'disk');

        documents.setText(doc.id, 'bb');
        release();
        await Promise.all([checking, loading]);

        expect(doc).toMatchObject({ text: 'bb', conflict: true });
        expect(documents.notice).toEqual(CONFLICT);
    });

    test('diskteki hal okunamazsa çakışma ve düğmeleri kalır', async () => {
        const { documents, backend, doc } = await openConflict();

        backend.readFile.mockRejectedValueOnce(errorOf('denied'));
        await documents.resolve(doc.id, 'disk');

        expect(doc).toMatchObject({ text: 'b', conflict: true });
        expect(documents.notice).toEqual({
            ...CONFLICT,
            tone: 'error',
            text: 'Bu dosya okunamıyor. Başka bir programda açıksa kapatıp yeniden dene.',
        });

        await documents.resolve(doc.id, 'disk');
        expect(doc).toMatchObject({ text: 'c', conflict: false });
        expect(documents.notice).toBeNull();
    });

    test('çakışma uyarısı yalnızca kendi belgesindedir', async () => {
        const { documents, put, doc } = await openConflict();

        put(OTHER, 'x');
        await documents.open(OTHER);
        expect(documents.notice).toBeNull();

        documents.currentId = doc.id;
        expect(documents.notice).toEqual(CONFLICT);
    });

    test('yeni çakışma eski hata satırının yerine geçer', async () => {
        const { documents, put } = await openEdited();

        await documents.open(OTHER);
        expect(documents.notice?.text).toBe(NOT_FOUND);

        put(NOTE, 'c');
        await documents.checkDisk();
        expect(documents.notice).toEqual(CONFLICT);
    });

    test('odaklanma, çakışan belgedeki yeni hatayı silmez', async () => {
        const { documents, backend, doc } = await openConflict();

        backend.pickSavePath.mockResolvedValueOnce(OTHER);
        backend.saveFile.mockRejectedValueOnce(errorOf('denied'));
        await documents.saveAs(doc.id);
        await documents.checkDisk();

        expect(documents.notice?.text).toBe(NOT_WRITABLE);
    });

    test('dışarıdan verilen uyarı açık belgede görünür', async () => {
        const { documents } = await openNote();
        const notice = { tone: 'info' as const, text: 'PDF kaydedildi', actions: [] };

        documents.notice = notice;
        expect(documents.notice).toEqual(notice);

        documents.notice = null;
        expect(documents.notice).toBeNull();
    });
});

describe('silinen dosya', () => {
    test('metin durur ve belge kaydedilmemiş sayılır', async () => {
        const { documents, remove, doc } = await openNote();

        remove(NOTE);
        await documents.checkDisk();

        expect(doc).toMatchObject({ text: 'a', missing: true, conflict: false });
        expect(isDirty(doc)).toBe(true);
        expect(documents.notice).toEqual(MISSING);
    });

    test('uyarı yalnızca kendi belgesindedir ve dosya geri gelince kalkar', async () => {
        const { documents, remove, put } = await openNote();
        const { currentId } = documents;

        remove(NOTE);
        await documents.checkDisk();
        documents.create();
        expect(documents.notice).toBeNull();

        documents.currentId = currentId;
        expect(documents.notice).toEqual(MISSING);

        put(NOTE, 'a');
        await documents.checkDisk();
        expect(documents.notice).toBeNull();
    });

    test('uyarı, kaydetme hatasının yerine geçmez', async () => {
        const { documents, backend, remove, doc } = await openNote();

        remove(NOTE);
        await documents.checkDisk();
        backend.saveFile.mockRejectedValueOnce(errorOf('denied'));
        await documents.save(doc.id);

        expect(documents.notice).toMatchObject({ tone: 'error', text: NOT_WRITABLE });
    });

    test('kaydetmek dosyayı yeniden yazar', async () => {
        const { documents, backend, remove, fileAt, doc } = await openNote();

        remove(NOTE);
        await documents.checkDisk();

        expect(await documents.save(doc.id)).toBe(true);
        expect(backend.saveFile.mock.lastCall![0].expected).toBe('');
        expect(fileAt(NOTE)!.text).toBe('a');
        expect(doc.missing).toBe(false);
        expect(isDirty(doc)).toBe(false);
    });

    test('kaydederken silindiği görülen dosya hata değildir', async () => {
        const { documents, remove, doc } = await openEdited();

        remove(NOTE);

        expect(await documents.save(doc.id)).toBe(false);
        expect(doc).toMatchObject({ text: 'b', missing: true, conflict: false });
        expect(documents.notice).toEqual(MISSING);
        expect(await documents.save(doc.id)).toBe(true);
        expect(documents.notice).toBeNull();
    });

    test('yerine gelen başka dosyanın üstüne yazılmaz', async () => {
        const { documents, remove, put, fileAt, doc } = await openNote();

        remove(NOTE);
        await documents.checkDisk();
        put(NOTE, 'c');

        expect(await documents.save(doc.id)).toBe(false);
        expect(fileAt(NOTE)!.text).toBe('c');
        expect(doc).toMatchObject({ text: 'a', conflict: true });
        expect(isDirty(doc)).toBe(true);
        expect(documents.notice).toEqual(CONFLICT);

        await documents.resolve(doc.id, 'mine');
        expect(await documents.save(doc.id)).toBe(true);
        expect(fileAt(NOTE)!.text).toBe('a');
    });

    test('tam yazılırken yerine gelen dosyanın üstüne yazılmaz', async () => {
        const { documents, backend, remove, put, hold, fileAt, doc } = await openNote();

        remove(NOTE);
        await documents.checkDisk();

        const release = hold('saveFile');
        const saving = documents.save(doc.id);

        await vi.waitFor(() => expect(backend.saveFile).toHaveBeenCalled());
        put(NOTE, 'c');
        release();

        expect(await saving).toBe(false);
        expect(fileAt(NOTE)!.text).toBe('c');
        expect(doc).toMatchObject({ text: 'a', conflict: true });
        expect(documents.notice).toEqual(CONFLICT);
    });

    test('yerine gelen başka dosya bellekteki metni sessizce silmez', async () => {
        const { documents, remove, put, doc } = await openNote();

        remove(NOTE);
        await documents.checkDisk();
        put(NOTE, 'c');
        await documents.checkDisk();

        expect(doc).toMatchObject({ text: 'a', conflict: true, missing: false });
        expect(isDirty(doc)).toBe(true);
    });

    test('aynı haliyle geri gelen dosya belgeyi temizler', async () => {
        const { documents, remove, put, doc } = await openNote();

        remove(NOTE);
        await documents.checkDisk();
        expect(isDirty(doc)).toBe(true);

        put(NOTE, 'a');
        await documents.checkDisk();

        expect(doc.missing).toBe(false);
        expect(isDirty(doc)).toBe(false);
    });

    test('çakışma sorusu sırasında silinen dosya eksik sayılır', async () => {
        for (const keep of ['disk', 'mine'] as const) {
            const { documents, remove, fileAt, doc } = await openConflict();

            remove(NOTE);
            await documents.resolve(doc.id, keep);

            expect(doc).toMatchObject({ text: 'b', missing: true, conflict: false });
            expect(await documents.save(doc.id)).toBe(true);
            expect(fileAt(NOTE)!.text).toBe('b');
        }
    });
});

describe('disk denetimi', () => {
    test('aynı belgenin kaydını bekler', async () => {
        const { documents, backend, hold, doc } = await openEdited();
        const release = hold('saveFile');
        const saving = documents.save(doc.id);
        const checking = documents.checkDisk();

        await pass();
        expect(backend.fileVersion).not.toHaveBeenCalled();

        release();
        await Promise.all([saving, checking]);
        expect(backend.fileVersion).toHaveBeenCalledTimes(1);
        expect(doc).toMatchObject({ text: 'b', saved: 'b', conflict: false });
    });

    test('üst üste binmez', async () => {
        const { documents, backend, hold } = await openNote();
        const release = hold('fileVersion');
        const checks = [documents.checkDisk(), documents.checkDisk()];

        await pass();
        expect(backend.fileVersion).toHaveBeenCalledTimes(1);

        release();
        await Promise.all(checks);
    });

    test('bir belgedeki hata diğerlerini durdurmaz ve gösterilmez', async () => {
        const { documents, backend, put, doc } = await openEdited();

        put(OTHER, 'x');
        await documents.open(OTHER);
        put(OTHER, 'y');
        backend.fileVersion.mockRejectedValueOnce(errorOf('denied'));
        await documents.checkDisk();

        expect(docAt(documents, OTHER).text).toBe('y');
        expect(doc).toMatchObject({ text: 'b', conflict: false, missing: false });

        for (const { id } of documents.docs) {
            documents.currentId = id;
            expect(documents.notice).toBeNull();
        }
    });
});

describe('kurtarma kopyası', () => {
    test('son değişiklikten en geç 2 saniye sonra yazılır', async () => {
        const { documents, backend, doc } = await openNote('a', { eol: 'crlf', bom: true });

        documents.setText(doc.id, 'b');
        await pass(1000);
        documents.setText(doc.id, 'bc');
        expect(backend.recoveryWrite).not.toHaveBeenCalled();

        await pass(2000);
        expect(backend.recoveryWrite).toHaveBeenLastCalledWith({
            id: doc.id,
            path: NOTE,
            name: 'Not.md',
            text: 'bc',
            eol: 'crlf',
            bom: true,
            version: 'crlf true a',
        });
    });

    test('durmadan yazarken de en az 2 saniyede bir yazılır', async () => {
        const { documents, backend, copies, doc } = await openNote('');
        let typed = '';

        for (let second = 1; second <= 10; second++) {
            typed += 'a';
            documents.setText(doc.id, typed);
            await pass(1000);

            if (second > 1) expect(copies.get(doc.id)!.text.length).toBeGreaterThan(second - 2);
        }

        expect(backend.recoveryWrite).toHaveBeenCalledTimes(5);
    });

    test('geri alınarak temizlenen belgenin kopyası silinir', async () => {
        const { documents, backend, copies, doc } = await openEdited();

        await pass(2000);
        expect(copies.has(doc.id)).toBe(true);

        documents.setText(doc.id, 'bc');
        documents.setText(doc.id, 'a');
        await pass(5000);

        expect(copies.has(doc.id)).toBe(false);
        expect(backend.recoveryWrite).toHaveBeenCalledTimes(1);
    });

    test('kaydedince silinir ve geri gelmez', async () => {
        const { documents, backend, copies, doc } = await openEdited();

        await pass(2000);
        documents.setText(doc.id, 'bc');
        await documents.save(doc.id);
        expect(backend.recoveryRemove).toHaveBeenCalledExactlyOnceWith(doc.id);
        expect(copies.size).toBe(0);

        await pass(5000);
        expect(copies.size).toBe(0);
    });

    test('kaydetme bitmeden silinmez', async () => {
        const { documents, copies, hold, doc } = await openEdited();

        await pass(2000);

        const release = hold('saveFile');
        const saving = documents.save(doc.id);

        await pass(5000);
        expect(copies.has(doc.id)).toBe(true);

        release();
        await saving;
        expect(copies.has(doc.id)).toBe(false);
    });

    test('süren yazma bitmeden yenisi yazılmaz ve silinmez', async () => {
        const { documents, backend, copies, hold, doc } = await openEdited();
        const release = hold('recoveryWrite');

        await pass(2000);
        documents.setText(doc.id, 'bc');
        await pass(2000);
        expect(backend.recoveryWrite).toHaveBeenCalledTimes(1);

        const onSaved = vi.fn();
        const saving = documents.save(doc.id).then(onSaved);

        await pass(2000);
        expect(backend.recoveryRemove).not.toHaveBeenCalled();
        expect(onSaved).not.toHaveBeenCalled();

        release();
        await saving;
        await pass(5000);
        expect(copies.size).toBe(0);
    });

    test('kaydederken yazılanın kopyası yeni sürümü taşır', async () => {
        const { documents, copies, hold, doc } = await openEdited();
        const release = hold('saveFile');
        const saving = documents.save(doc.id);

        documents.setText(doc.id, 'c');
        await pass(3000);
        release();
        await saving;
        await pass(2000);

        expect(copies.get(doc.id)).toMatchObject({ text: 'c', version: 'lf false b' });
    });

    test('silinen dosyanın metni de kopyalanır', async () => {
        const { documents, copies, remove, doc } = await openNote();

        remove(NOTE);
        await documents.checkDisk();
        await pass(2000);

        expect(copies.get(doc.id)).toMatchObject({ path: NOTE, text: 'a' });
    });

    test('çakışan belgenin kopyası eski sürümü korur', async () => {
        const { documents, copies, doc } = await openConflict();

        documents.setText(doc.id, 'bb');
        await pass(2000);
        expect(copies.get(doc.id)).toMatchObject({ text: 'bb', version: 'lf false a' });

        await documents.resolve(doc.id, 'mine');
        await pass(2000);
        expect(copies.get(doc.id)).toMatchObject({ text: 'bb', version: 'lf false c' });

        documents.setText(doc.id, 'c');
        await pass();
        expect(copies.has(doc.id)).toBe(false);
    });

    test('diskteki hal yüklenince silinir', async () => {
        const { documents, copies, doc } = await openConflict();

        await pass(2000);
        expect(copies.has(doc.id)).toBe(true);

        await documents.resolve(doc.id, 'disk');
        await pass(5000);
        expect(copies.size).toBe(0);
    });

    test('yazılamazsa söylenir ve sonraki değişiklikte yeniden denenir', async () => {
        const { documents, backend, copies, doc } = await openEdited();

        backend.recoveryWrite.mockRejectedValueOnce({ kind: 'other', message: 'os error 112' });
        await pass(2000);
        expect(documents.notice).toEqual({
            tone: 'error',
            text: 'Kurtarma kopyası yazılamadı. Metni kaybetmemek için belgeyi kaydet.',
            actions: [],
        });

        documents.setText(doc.id, 'bc');
        await pass(2000);
        expect(copies.get(doc.id)!.text).toBe('bc');
    });

    test('yazılamaması çakışma sorusunu örtmez', async () => {
        const { documents, backend } = await openConflict();

        backend.recoveryWrite.mockRejectedValueOnce({ kind: 'other', message: 'os error 112' });
        await pass(2000);

        expect(documents.notice).toEqual(CONFLICT);
    });
});

describe('hepsini bırakma', () => {
    test('kopyalar silinir, geriye yalnızca temiz belgeler kalır', async () => {
        const { documents, copies, put } = await openEdited();

        put(OTHER, 'x');
        await documents.open(OTHER);
        documents.create();
        documents.setText(documents.currentId, 'taslak');
        await pass(2000);
        expect(copies.size).toBe(2);

        await documents.discardAll();
        expect(copies.size).toBe(0);
        expect(namesOf(documents)).toEqual(['Başka.md']);
        expect(currentOf(documents).path).toBe(OTHER);
    });

    test('hiç temiz belge yoksa boş belge kalır', async () => {
        const { documents } = await openEdited();

        await documents.discardAll();

        expect(namesOf(documents)).toEqual(['Adsız']);
        expect(currentOf(documents).text).toBe('');
    });

    test('geç kalan yazma kopyayı geri getirmez', async () => {
        const { documents, backend, copies, hold, doc } = await openEdited();
        const release = hold('recoveryWrite');

        await pass(2000);
        expect(backend.recoveryWrite).toHaveBeenCalledTimes(1);
        documents.setText(doc.id, 'bc');

        const onDiscarded = vi.fn();
        const discarding = documents.discardAll().then(onDiscarded);

        await pass(2000);
        expect(onDiscarded).not.toHaveBeenCalled();
        release();
        await discarding;
        await pass(5000);

        expect(copies.size).toBe(0);
    });

    test('sonradan hata veren kaydetme bırakılan belgeyi geri getirmez', async () => {
        const { documents, backend, hold } = await openEdited();
        const release = hold('saveFile');
        const saving = documents.saveAll();

        backend.saveFile.mockRejectedValue(errorOf('denied'));
        await documents.discardAll();
        release();

        expect(await saving).toBe(false);
        expect(currentOf(documents).name).toBe('Adsız');
        expect(documents.notice).toBeNull();
    });

    test('sırada bekleyen kaydetme bırakılan metni yazmaz', async () => {
        const { documents, hold, fileAt, doc } = await openEdited();
        const release = hold('saveFile');
        const first = documents.save(doc.id);

        documents.setText(doc.id, 'c');

        const second = documents.save(doc.id);

        await documents.discardAll();
        release();

        expect(await Promise.all([first, second])).toEqual([true, false]);
        expect(fileAt(NOTE)!.text).toBe('b');
    });
});

describe('hepsini kaydetme', () => {
    const openThree = async () => {
        const context = setup();
        const { documents, put } = context;

        for (const path of [NOTE, OTHER, THIRD]) {
            put(path, 'a');
            await documents.open(path);
            documents.setText(documents.currentId, 'b');
        }

        return context;
    };

    test('bütün kirli belgeleri yazar', async () => {
        const { documents, files } = await openThree();

        expect(await documents.saveAll()).toBe(true);
        expect([...files.values()].map(({ text }) => text)).toEqual(['b', 'b', 'b']);
        expect(documents.docs.some(isDirty)).toBe(false);
    });

    test('adsız belge yeri sorulurken görünür ve kendi başlığını önerir', async () => {
        const { documents, backend, fileAt } = setup();
        const asked: string[][] = [];

        for (const text of ['# Bir', '# İki']) {
            documents.create();
            documents.setText(documents.currentId, text);
        }

        backend.pickSavePath.mockImplementation(async (name) => {
            asked.push([name, currentOf(documents).text]);

            return `C:\\Notlar\\${name}`;
        });

        expect(await documents.saveAll()).toBe(true);
        expect(asked).toEqual([
            ['Bir.md', '# Bir'],
            ['İki.md', '# İki'],
        ]);
        expect(fileAt('C:\\Notlar\\Bir.md')!.text).toBe('# Bir');
        expect(fileAt('C:\\Notlar\\İki.md')!.text).toBe('# İki');
    });

    test('kaydedilemeyen belgede durur ve onu gösterir', async () => {
        const { documents, backend, fileAt } = await openThree();

        backend.saveFile.mockResolvedValueOnce('lf false b');
        backend.saveFile.mockRejectedValueOnce(errorOf('denied'));

        expect(await documents.saveAll()).toBe(false);
        expect(backend.saveFile).toHaveBeenCalledTimes(2);
        expect(documents.docs.map(isDirty)).toEqual([false, true, true]);
        expect(fileAt(THIRD)!.text).toBe('a');
        expect(currentOf(documents).path).toBe(OTHER);
        expect(documents.notice?.text).toBe(NOT_WRITABLE);
    });

    test('çakışan belgeyi yazmaz', async () => {
        const { documents, put, fileAt } = await openThree();

        put(OTHER, 'c');
        await documents.checkDisk();

        expect(await documents.saveAll()).toBe(false);
        expect(fileAt(OTHER)!.text).toBe('c');
        expect(docAt(documents, OTHER)).toMatchObject({ text: 'b', conflict: true });
        expect(documents.notice).toEqual(CONFLICT);
    });

    test('adsız belgede vazgeçilince durur', async () => {
        const { documents, backend } = setup();

        for (const text of ['bir', 'iki']) {
            documents.create();
            documents.setText(documents.currentId, text);
        }

        expect(await documents.saveAll()).toBe(false);
        expect(backend.pickSavePath).toHaveBeenCalledTimes(1);
        expect(documents.docs.map(({ text }) => text)).toEqual(['bir', 'iki']);
    });

    test('o sırada yazılan metin de kaydedilmeden bitmez', async () => {
        const { documents, hold, fileAt, doc } = await openEdited();
        const release = hold('saveFile');
        const saving = documents.saveAll();

        documents.setText(doc.id, 'c');
        release();

        expect(await saving).toBe(true);
        expect(fileAt(NOTE)!.text).toBe('c');
    });
});

describe('birden çok dosyayı açma', () => {
    test('hepsi sırayla eklenir, ilki gösterilir', async () => {
        const { documents, put } = await openEdited();

        put(OTHER, 'b');
        put(THIRD, 'c');
        await documents.openAll([THIRD, OTHER]);

        expect(namesOf(documents)).toEqual(['Not.md', 'Üçüncü.md', 'Başka.md']);
        expect(currentOf(documents).path).toBe(THIRD);
        expect(isDirty(docAt(documents, NOTE))).toBe(true);
    });

    test('zaten açık dosya kaydedilmemiş metniyle gösterilir', async () => {
        const { documents, put, doc } = await openEdited('yazılan');

        put(OTHER, 'b');
        await documents.open(OTHER);
        await documents.openAll([NOTE]);

        expect(documents.currentId).toBe(doc.id);
        expect(doc.text).toBe('yazılan');
        expect(namesOf(documents)).toEqual(['Not.md', 'Başka.md']);
    });

    test('açılamayan dosya söylenir, sonraki gösterilir', async () => {
        const { documents, put } = await openNote();

        put(OTHER, 'b');
        await documents.openAll([THIRD, OTHER]);

        expect(currentOf(documents).path).toBe(OTHER);
        expect(documents.notice).toEqual({ tone: 'error', text: NOT_FOUND, actions: [] });
    });

    test('hiçbiri açılamazsa belge yerinde kalır', async () => {
        const { documents, doc } = await openEdited();

        await documents.openAll([THIRD]);

        expect(documents.currentId).toBe(doc.id);
        expect(documents.notice?.text).toBe(NOT_FOUND);
    });
});

describe('açılış', () => {
    test('son dosya yoksa boş belge gelir, hata çıkmaz', async () => {
        for (const lastFile of [null, NOTE]) {
            const { documents } = setup();

            await documents.restore({ ...SETTINGS, lastFile }, []);

            expect(namesOf(documents)).toEqual(['Adsız']);
            expect(currentOf(documents).name).toBe('Adsız');
            expect(documents.notice).toBeNull();
        }
    });

    test('son dosya açılır', async () => {
        const { documents, put } = setup();

        put(NOTE, 'a');
        await documents.restore({ ...SETTINGS, lastFile: NOTE }, []);

        expect(namesOf(documents)).toEqual(['Not.md']);
        expect(currentOf(documents).text).toBe('a');
    });

    test('başlangıç dosyaları son dosyanın yerine, sırayla açılır ve ilki gösterilir', async () => {
        const { documents, put } = setup();

        for (const path of [NOTE, OTHER, THIRD]) put(path, 'a');
        await documents.restore({ ...SETTINGS, lastFile: NOTE }, [THIRD, OTHER]);

        expect(namesOf(documents)).toEqual(['Üçüncü.md', 'Başka.md']);
        expect(currentOf(documents).path).toBe(THIRD);
    });

    test('açılamayan başlangıç dosyası söylenir, sonraki gösterilir', async () => {
        const { documents, put } = setup();

        put(OTHER, 'a');
        await documents.restore(SETTINGS, [NOTE, OTHER]);

        expect(currentOf(documents).path).toBe(OTHER);
        expect(documents.notice).toMatchObject({ tone: 'error', text: NOT_FOUND });
    });

    test('hiçbir başlangıç dosyası açılamazsa boş belge ve neden görünür', async () => {
        const { documents } = setup();

        await documents.restore(SETTINGS, [NOTE]);

        expect(namesOf(documents)).toEqual(['Adsız']);
        expect(documents.notice).toMatchObject({ tone: 'error', text: NOT_FOUND });
    });

    test('kopya aynı kimlikle ve kirli gelir, ilki gösterilir', async () => {
        const { documents, copies, put } = setup();

        put(NOTE, 'a');
        copies.set('kopya-1', copyOf());
        copies.set('kopya-2', copyOf({ id: 'kopya-2', path: null, name: 'Adsız', text: 'c' }));
        await documents.restore(SETTINGS, []);

        expect(documents.docs.map(({ id }) => id)).toEqual(['kopya-1', 'kopya-2']);
        expect(documents.docs.map(isDirty)).toEqual([true, true]);
        expect(documents.currentId).toBe('kopya-1');
        expect(documents.docs[0]).toMatchObject({
            path: NOTE,
            text: 'b',
            saved: 'a',
            conflict: false,
            missing: false,
        });
        expect(copies.size).toBe(2);
        expect(await documents.save('kopya-1')).toBe(true);
    });

    test('gösterilmeyen kopya söylenir', async () => {
        const { documents, copies, put } = setup();

        put(OTHER, 'a');
        copies.set('kopya-1', copyOf({ path: null, name: 'Adsız' }));
        await documents.restore(SETTINGS, [OTHER]);

        expect(currentOf(documents).path).toBe(OTHER);
        expect(documents.notice).toEqual(RECOVERED);
    });

    test('gösterilen kopya ayrıca söylenmez', async () => {
        const { documents, copies } = setup();

        copies.set('kopya-1', copyOf({ path: null, name: 'Adsız' }));
        await documents.restore(SETTINGS, []);

        expect(documents.currentId).toBe('kopya-1');
        expect(documents.notice).toBeNull();
    });

    test('gösterilmeyen kopya, hatanın ve çakışmanın yerine geçmez', async () => {
        const { documents, copies, put } = setup();

        put(NOTE, 'c');
        copies.set('kopya-1', copyOf());
        copies.set('kopya-2', copyOf({ id: 'kopya-2', path: null, name: 'Adsız' }));
        await documents.restore(SETTINGS, []);
        expect(documents.notice).toEqual(CONFLICT);

        const other = setup();

        other.put(OTHER, 'a');
        other.copies.set('kopya-1', copyOf({ path: null, name: 'Adsız' }));
        await other.documents.restore(SETTINGS, [THIRD, OTHER]);
        expect(other.documents.notice).toMatchObject({ tone: 'error', text: NOT_FOUND });
    });

    test('son dosya kopyaların önünde gösterilir ve ikinci kez açılmaz', async () => {
        const { documents, copies, put } = setup();

        put(NOTE, 'a');
        copies.set('kopya-0', copyOf({ id: 'kopya-0', path: null, name: 'Adsız' }));
        copies.set('kopya-1', copyOf());
        await documents.restore({ ...SETTINGS, lastFile: NOTE }, []);

        expect(documents.docs).toHaveLength(2);
        expect(currentOf(documents)).toMatchObject({ id: 'kopya-1', text: 'b' });
    });

    test('yolu olmayan kopya eski adıyla adsız belgedir', async () => {
        const { documents, copies, backend } = setup();

        copies.set('kopya-1', copyOf({ path: null }));
        await documents.restore(SETTINGS, []);

        expect(currentOf(documents)).toMatchObject({
            path: null,
            name: 'Not.md',
            text: 'b',
            version: null,
            conflict: false,
            missing: false,
        });

        await documents.save('kopya-1');
        expect(backend.pickSavePath).toHaveBeenCalledExactlyOnceWith('Not.md', null, 'md');
        expect(backend.saveFile).not.toHaveBeenCalled();
    });

    test('dosya bu arada değişmişse kopya çakışmayla gelir', async () => {
        const { documents, copies, put, fileAt } = setup();

        put(NOTE, 'c');
        copies.set('kopya-1', copyOf());
        await documents.restore(SETTINGS, []);

        expect(currentOf(documents)).toMatchObject({ text: 'b', conflict: true });
        expect(documents.notice).toEqual(CONFLICT);
        expect(await documents.save('kopya-1')).toBe(false);
        expect(fileAt(NOTE)!.text).toBe('c');
    });

    test('dosya silinmişse kopya eksik olarak gelir', async () => {
        const { documents, copies, fileAt } = setup();

        copies.set('kopya-1', copyOf());
        await documents.restore(SETTINGS, []);

        expect(currentOf(documents)).toMatchObject({ text: 'b', missing: true, conflict: false });
        expect(await documents.save('kopya-1')).toBe(true);
        expect(fileAt(NOTE)!.text).toBe('b');
    });

    test('kopya disktekiyle aynıysa belge temizdir ve kopya silinir', async () => {
        for (const version of ['lf false a', 'lf false b']) {
            const { documents, copies, put } = setup();

            put(NOTE, 'b');
            copies.set('kopya-1', copyOf({ version }));
            await documents.restore(SETTINGS, []);

            expect(currentOf(documents)).toMatchObject({
                text: 'b',
                version: 'lf false b',
                conflict: false,
            });
            expect(isDirty(currentOf(documents))).toBe(false);
            expect(copies.size).toBe(0);
        }
    });

    test.each(['b', ''])('dosya okunamasa da kopyadaki metin durur: "%s"', async (text) => {
        const { documents, copies, backend, put, fileAt } = setup();

        put(NOTE, 'a');
        copies.set('kopya-1', copyOf({ text }));
        backend.fileVersion.mockRejectedValueOnce(errorOf('denied'));
        await documents.restore(SETTINGS, []);

        const doc = currentOf(documents);

        expect(doc).toMatchObject({ id: 'kopya-1', path: NOTE, text });
        expect(isDirty(doc)).toBe(true);
        expect(copies.size).toBe(1);

        await documents.checkDisk();
        expect(doc).toMatchObject({ text, saved: 'a', conflict: false, missing: false });
        expect(await documents.save(doc.id)).toBe(true);
        expect(fileAt(NOTE)!.text).toBe(text);
    });

    test('okunamayan dosya kopyanın sürümünden farklıysa üstüne yazılmaz', async () => {
        const { documents, copies, backend, put, fileAt } = setup();

        put(NOTE, 'c');
        copies.set('kopya-1', copyOf());
        backend.fileVersion.mockRejectedValueOnce(errorOf('denied'));
        await documents.restore(SETTINGS, []);

        expect(await documents.save('kopya-1')).toBe(false);
        expect(currentOf(documents)).toMatchObject({ text: 'b', conflict: true });
        expect(fileAt(NOTE)!.text).toBe('c');
    });
});

test('verilen durum nesnesi her değişikliği bildirir', async () => {
    const { documents, put, fileAt, remove } = setup(reactive(createDocumentsState()));
    const view = computed(() => ({
        docs: documents.docs.map((doc) => [doc.name, doc.text, isDirty(doc)]),
        current: currentOf(documents)?.name,
        notice: documents.notice?.text,
    }));

    documents.create();
    expect(view.value).toEqual({ docs: [['Adsız', '', false]], current: 'Adsız' });

    put(NOTE, 'a');
    await documents.open(NOTE);
    expect(view.value).toEqual({ docs: [['Not.md', 'a', false]], current: 'Not.md' });

    documents.setText(documents.currentId, 'b');
    expect(view.value.docs).toEqual([['Not.md', 'b', true]]);

    put(NOTE, 'c');
    await documents.checkDisk();
    expect(view.value.notice).toBe('Bu dosya dışarıda değişti');

    await documents.resolve(documents.currentId, 'mine');
    expect(view.value.notice).toBeUndefined();

    await documents.save(documents.currentId);
    expect(view.value.docs).toEqual([['Not.md', 'b', false]]);
    expect(fileAt(NOTE)!.text).toBe('b');

    remove(NOTE);
    await documents.checkDisk();
    expect(view.value.docs).toEqual([['Not.md', 'b', true]]);

    await documents.open(OTHER);
    expect(view.value.notice).toBe(NOT_FOUND);
});
