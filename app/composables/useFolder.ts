import type { Entry } from '~/utils/backend';

const FOLDER_ERROR = 'Bu klasör okunamadı. Taşınmış veya silinmiş olabilir.';

export type FolderRow = Entry & { level: number; isOpen: boolean };

export const useFolder = () => {
    const backend = useBackend();
    const documents = useDocuments();
    const { settings } = useSettings();
    // a folder is open while its entries are in here
    const listings = useState<Record<string, Entry[]>>('listings', () => ({}));

    const rowsOf = (folder: string, level = 1): FolderRow[] =>
        (listings.value[folder] ?? []).flatMap((entry) => [
            { ...entry, level, isOpen: entry.path in listings.value },
            ...rowsOf(entry.path, level + 1),
        ]);

    const rows = computed(() => rowsOf(settings.value.lastFolder ?? ''));

    const openFolder = async (path: string) => {
        listings.value = { [path]: await backend.listFolder(path) };
        settings.value.lastFolder = path;
    };

    const report = () => {
        documents.notice = { tone: 'error', text: FOLDER_ERROR, actions: [] };
    };

    const pickFolder = async () => {
        try {
            const folder = await backend.pickFolder();

            if (folder) await openFolder(folder.path);

            return folder !== null;
        } catch {
            report();

            return false;
        }
    };

    const toggleFolder = async (path: string) => {
        const { [path]: entries, ...others } = listings.value;

        if (entries) {
            listings.value = others;
            return;
        }

        try {
            listings.value[path] = await backend.listFolder(path);
        } catch {
            report();
        }
    };

    const refreshFolders = async () => {
        const refresh = async (path: string) => {
            const entries = await backend.listFolder(path);

            // it may have been closed meanwhile
            if (path in listings.value) listings.value[path] = entries;
        };

        // a folder that cannot be read at the moment keeps its old entries
        await Promise.allSettled(Object.keys(listings.value).map(refresh));
    };

    return { rows, openFolder, pickFolder, toggleFolder, refreshFolders };
};
