import { firstHeadingOf } from '~/editor/stats';
import type { AppError, Backend, Eol, FileDoc, Settings } from './backend';

export const UNTITLED = 'Adsız';
const MARKDOWN_NAME = /\.(?:md|markdown)$/i;
const FORBIDDEN_IN_NAMES = /[\\/:*?"<>|]|(?!\s)\p{Cc}/gu;
// the save dialog refuses names over 255 units, a letter may take two of them
const NAME_LENGTH = 100;
// the version of a file that must not exist yet
const NO_FILE = '';
const COPY_INTERVAL_MS = 2_000;

const CONFLICT = 'Bu dosya dışarıda değişti';
const MISSING = 'Bu dosya diskte bulunamadı. Kaydedersen yeniden oluşturulur.';
const TARGET_IS_DIRTY =
    'Bu dosya şu an açık ve kaydedilmemiş değişiklikleri var. Başka bir ad seç.';
const RECOVERED =
    'Kaydedilmemiş metin geri getirildi. Kenar çubuğundaki Dosyalar listesinde duruyor.';
const COPY_FAILED = 'Kurtarma kopyası yazılamadı. Metni kaybetmemek için belgeyi kaydet.';
const OPEN_ERRORS: ErrorTexts = {
    notFound: 'Bu dosya bulunamadı. Taşınmış veya silinmiş olabilir.',
    notUtf8: 'Bu dosya UTF-8 değil, bozulmaması için açılmadı.',
    denied: 'Bu dosya okunamıyor. Başka bir programda açıksa kapatıp yeniden dene.',
    other: 'Bu dosya açılamadı. Dosya aç penceresinden seçerek yeniden dene.',
};
const SAVE_ERRORS: ErrorTexts = {
    notFound: 'Bu dosyanın klasörü bulunamadı. Farklı kaydedebilirsin.',
    denied: 'Bu dosyaya yazılamıyor. Salt okunur veya başka bir programda açık olabilir. Farklı kaydedebilirsin.',
    other: 'Bu dosya kaydedilemedi. Farklı kaydedebilirsin.',
};

type ErrorTexts = Partial<Record<AppError['kind'], string>> & { other: string };

export interface Doc {
    id: string;
    path: string | null;
    name: string;
    text: string;
    saved: string;
    eol: Eol;
    bom: boolean;
    version: string | null;
    conflict: boolean;
    missing: boolean;
}

export type Notice = {
    tone: 'info' | 'error';
    text: string;
    actions: { label: string; run(): void }[];
};

export interface Documents {
    docs: Doc[];
    currentId: string;
    notice: Notice | null;
    create(): void;
    open(path: string): Promise<void>;
    openAll(paths: string[]): Promise<void>;
    openPicked(): Promise<void>;
    setText(id: string, text: string): void;
    save(id: string): Promise<boolean>;
    saveAs(id: string): Promise<boolean>;
    checkDisk(): Promise<void>;
    resolve(id: string, keep: 'disk' | 'mine'): Promise<void>;
    saveAll(): Promise<boolean>;
    discardAll(): Promise<void>;
    restore(settings: Settings, launchPaths: string[]): Promise<void>;
}

export type DocumentsState = {
    docs: Doc[];
    currentId: string;
    message: { owner: string; notice: Notice } | null;
};

const folderLengthOf = (path: string) => path.lastIndexOf('\\') + 1;

const loadFile = (doc: Doc, file: FileDoc) =>
    Object.assign(doc, { ...file, saved: file.text, conflict: false, missing: false });

const createTurns = () => {
    const turns = new Map<string, Promise<unknown>>();

    return async <T>(id: string, task: () => Promise<T>) => {
        // without a turn before it a task starts at once, so a save takes the text of that moment
        while (turns.has(id)) await turns.get(id);

        const turn = task();
        const settled = turn.catch(() => null);

        turns.set(id, settled);

        try {
            return await turn;
        } finally {
            turns.delete(id);
        }
    };
};

export const errorTextOf = (error: unknown, texts: ErrorTexts) => {
    const appError = error as AppError;

    if (appError.kind === 'other') return `${texts.other} ${appError.message}`;

    return texts[appError.kind] ?? texts.other;
};

export const folderOf = (path: string | null) => path && path.slice(0, folderLengthOf(path));

export const withoutExtension = (name: string) => name.replace(MARKDOWN_NAME, '');

export const exportNameOf = (name: string, heading: string) => {
    if (name !== UNTITLED) return withoutExtension(name);

    const allowed = heading.replaceAll(FORBIDDEN_IN_NAMES, '').replaceAll(/\s+/g, ' ').trim();
    const letters = [...allowed].slice(0, NAME_LENGTH);

    return letters.join('').replace(/[\s.]+$/, '') || UNTITLED;
};

export const isDirty = (doc: Doc) => doc.text !== doc.saved || doc.missing;

export const createDocumentsState = (): DocumentsState => ({
    docs: [],
    currentId: '',
    message: null,
});

export const createDocuments = (
    backend: Backend,
    state: DocumentsState = createDocumentsState(),
): Documents => {
    const takeTurn = createTurns();
    const takeCopyTurn = createTurns();
    const scheduledCopies = new Set<string>();

    const find = (id: string) => state.docs.find((doc) => doc.id === id);

    const findByPath = (path: string) => state.docs.find((doc) => doc.path === path);

    const withDoc = <T>(id: string, task: (doc: Doc) => Promise<T>) =>
        takeTurn(id, async () => {
            const doc = find(id);

            // it may have been closed while an earlier task was running
            return doc && task(doc);
        });

    const add = (fields: Partial<Doc> = {}) => {
        const doc: Doc = {
            id: crypto.randomUUID(),
            path: null,
            name: UNTITLED,
            text: '',
            saved: '',
            eol: 'lf',
            bom: false,
            version: null,
            conflict: false,
            missing: false,
            ...fields,
        };

        state.docs.push(doc);

        return doc.id;
    };

    const show = (id: string) => {
        state.docs = state.docs.filter((doc) => doc.id === id || doc.path || isDirty(doc));
        state.currentId = id;
    };

    const report = (owner: string, text: string, actions: Notice['actions'] = []) => {
        state.message = { owner, notice: { tone: 'error', text, actions } };
    };

    const writeCopy = async (id: string) => {
        const doc = find(id);

        if (!doc || !isDirty(doc)) return;

        const { path, name, text, eol, bom, version } = doc;

        try {
            await backend.recoveryWrite({ id, path, name, text, eol, bom, version });
        } catch {
            if (!state.message && !doc.conflict) report(id, COPY_FAILED);
        }
    };

    const scheduleCopy = (id: string) => {
        if (scheduledCopies.has(id)) return;

        scheduledCopies.add(id);
        setTimeout(() => {
            scheduledCopies.delete(id);
            takeCopyTurn(id, () => writeCopy(id)).catch(() => null);
        }, COPY_INTERVAL_MS);
    };

    // a copy that cannot be removed is compared with the disk at the next start
    const removeCopy = (id: string) =>
        takeCopyTurn(id, () => backend.recoveryRemove(id)).catch(() => null);

    const updateCopy = async (doc: Doc) => {
        if (isDirty(doc)) scheduleCopy(doc.id);
        else await removeCopy(doc.id);
    };

    const markConflict = (doc: Doc) => {
        if (!doc.conflict && state.message?.owner === doc.id) state.message = null;

        doc.conflict = true;
    };

    const compareWithFile = (doc: Doc, file: FileDoc) => {
        if (!isDirty(doc) || doc.text === file.text) {
            loadFile(doc, file);
            return;
        }

        if (file.version === doc.version) doc.conflict = false;
        else markConflict(doc);

        // the version stays the old one, it is what tells the conflict after a crash
        Object.assign(doc, { saved: file.text, missing: false });
    };

    const checkDoc = async (doc: Doc) => {
        const version = await backend.fileVersion(doc.path!);

        if (version === doc.version && !doc.conflict && !doc.missing) return;

        const wasDirty = isDirty(doc);

        if (version === null) {
            Object.assign(doc, { missing: true, conflict: false });
        } else {
            // also holds when the file cannot be read
            if (wasDirty && version !== doc.version) markConflict(doc);
            compareWithFile(doc, await backend.readFile(doc.path!));
        }

        if (isDirty(doc) !== wasDirty) await updateCopy(doc);
    };

    const write = async (doc: Doc, path: string, expected: string | null) => {
        const { text, eol, bom } = doc;
        const version = await backend.saveFile({ path, text, eol, bom, expected });

        Object.assign(doc, {
            path,
            name: path.slice(folderLengthOf(path)),
            saved: text,
            version,
            conflict: false,
            missing: false,
        });
        await updateCopy(doc);
    };

    const saveDocAs = async (doc: Doc) => {
        state.message = null;

        const { id, name, text } = doc;
        const title = name === UNTITLED ? exportNameOf(name, firstHeadingOf(text)) : name;
        const suggested = MARKDOWN_NAME.test(title) ? title : `${title}.md`;

        try {
            const path = await backend.pickSavePath(suggested, folderOf(doc.path), 'md');

            if (!path) return false;

            const isOther = (other: Doc) => other.id !== id && other.path === path;

            if (state.docs.some((other) => isOther(other) && isDirty(other))) {
                report(id, TARGET_IS_DIRTY);
                return false;
            }

            // the dialog has already asked about an existing file
            await write(doc, path, null);

            // a file opened from outside meanwhile replaces a document that is still empty
            if (!find(id)) return true;

            state.docs = state.docs.filter((other) => !isOther(other) || isDirty(other));

            if (!find(state.currentId)) state.currentId = id;

            return true;
        } catch (error) {
            report(id, errorTextOf(error, SAVE_ERRORS));
            return false;
        }
    };

    const saveDoc = async (doc: Doc) => {
        state.message = null;

        if (!isDirty(doc)) return true;
        if (!doc.path) return saveDocAs(doc);
        if (doc.conflict) return false;

        try {
            const expected = doc.missing
                ? ((await backend.fileVersion(doc.path)) ?? NO_FILE)
                : doc.version;

            if (expected === NO_FILE || expected === doc.version) {
                await write(doc, doc.path, expected);
                return true;
            }
        } catch (error) {
            if ((error as AppError).kind !== 'changedOnDisk') {
                report(doc.id, errorTextOf(error, SAVE_ERRORS));
                return false;
            }
        }

        markConflict(doc);
        // the file may also be gone or hold the same text
        await checkDoc(doc).catch(() => null);

        return !isDirty(doc);
    };

    const save = async (id: string) => (await withDoc(id, saveDoc)) ?? false;

    const resolve = async (id: string, keep: 'disk' | 'mine') => {
        const { text } = find(id)!;

        await withDoc(id, async (doc) => {
            if (!doc.conflict) return;

            state.message = null;

            try {
                const version = await backend.fileVersion(doc.path!);

                if (version === null) {
                    Object.assign(doc, { missing: true, conflict: false });
                } else if (keep === 'mine') {
                    Object.assign(doc, { version, conflict: false });
                } else {
                    const file = await backend.readFile(doc.path!);

                    // the choice did not cover what was typed after it
                    if (doc.text === text) loadFile(doc, file);
                }

                await updateCopy(doc);
            } catch (error) {
                report(id, errorTextOf(error, OPEN_ERRORS), conflictActions(id));
            }
        });
    };

    const conflictActions = (id: string): Notice['actions'] => [
        { label: 'Diskteki hali yükle', run: () => resolve(id, 'disk') },
        { label: 'Benimkini koru', run: () => resolve(id, 'mine') },
    ];

    const checkDisk = async () => {
        const files = state.docs.filter((doc) => doc.path);

        // a locked file is checked again the next time
        await Promise.all(files.map(({ id }) => withDoc(id, checkDoc).catch(() => null)));
    };

    const addFile = (file: FileDoc) =>
        findByPath(file.path)?.id ?? add({ ...file, saved: file.text });

    const openFile = async (path: string) =>
        findByPath(path)?.id ?? addFile(await backend.readFile(path));

    const openFiles = async (paths: string[]) => {
        const opened: string[] = [];
        let failure = '';

        for (const path of paths) {
            try {
                opened.push(await openFile(path));
            } catch (error) {
                failure = errorTextOf(error, OPEN_ERRORS);
            }
        }

        return { opened, failure };
    };

    const openAll = async (paths: string[]) => {
        state.message = null;

        const { opened, failure } = await openFiles(paths);

        if (opened.length) show(opened[0]!);
        if (failure) report(state.currentId, failure);
    };

    return {
        get docs() {
            return state.docs;
        },
        get currentId() {
            return state.currentId;
        },
        set currentId(id) {
            show(id);
        },
        get notice(): Notice | null {
            const { message, currentId } = state;
            const doc = find(currentId);

            if (message?.owner === currentId) return message.notice;
            if (doc?.conflict) {
                return { tone: 'info', text: CONFLICT, actions: conflictActions(currentId) };
            }

            return doc?.missing ? { tone: 'info', text: MISSING, actions: [] } : null;
        },
        set notice(notice) {
            state.message = notice && { owner: state.currentId, notice };
        },
        create: () => {
            state.message = null;
            show(add());
        },
        open: (path) => openAll([path]),
        openAll,
        openPicked: async () => {
            state.message = null;

            try {
                const file = await backend.pickFile();

                if (file) show(addFile(file));
            } catch (error) {
                report(state.currentId, errorTextOf(error, OPEN_ERRORS));
            }
        },
        setText: (id, text) => {
            const doc = find(id)!;

            doc.text = text;
            updateCopy(doc).catch(() => null);
        },
        save,
        saveAs: async (id) => (await withDoc(id, saveDocAs)) ?? false,
        checkDisk,
        resolve,
        saveAll: async () => {
            for (let doc = state.docs.find(isDirty); doc; doc = state.docs.find(isDirty)) {
                // the save dialog asks about the document that is seen behind it
                if (!doc.path) show(doc.id);
                if (await save(doc.id)) continue;

                // its notice only shows on the document itself
                if (find(doc.id)) state.currentId = doc.id;

                return false;
            }

            return true;
        },
        discardAll: async () => {
            const discarded = state.docs.filter(isDirty);

            state.docs = state.docs.filter((doc) => !isDirty(doc));

            if (!find(state.currentId)) show(state.docs[0]?.id ?? add());

            await Promise.all(discarded.map(({ id }) => removeCopy(id)));
        },
        restore: async ({ lastFile }, launchPaths) => {
            for (const copy of await backend.recoveryList()) {
                const isFile = copy.path !== null;

                // missing until the file has been read, so the text never counts as saved
                add({ ...copy, version: isFile ? copy.version : null, missing: isFile });
            }

            await checkDisk();

            const { opened, failure } = await openFiles(launchPaths);

            if (lastFile && !launchPaths.length) {
                const last = await openFile(lastFile).catch(() => null);

                if (last) opened.push(last);
            }

            show(opened[0] ?? state.docs[0]?.id ?? add());

            const { id: owner, conflict, missing } = find(state.currentId)!;
            const isHidden = state.docs.some((doc) => doc.id !== owner && isDirty(doc));

            if (failure) {
                report(owner, failure);
            } else if (isHidden && !conflict && !missing) {
                state.message = { owner, notice: { tone: 'info', text: RECOVERED, actions: [] } };
            }
        },
    };
};
