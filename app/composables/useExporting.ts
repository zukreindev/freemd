import type { ExportRequest } from '~/utils/backend';
import type { Doc } from '~/utils/documents';

const REVEAL_ERROR = 'Bu dosya gösterilemedi. Taşınmış veya silinmiş olabilir.';
const EXPORT_ERRORS = {
    denied: 'Bu dosya başka bir programda açık olabilir. Kapatıp yeniden dene.',
    notFound: 'Bu klasör bulunamadı. Başka bir yer seçip yeniden dene.',
    other: 'Dosya oluşturulamadı. Yeniden dene veya başka bir yer seç.',
};

export const useExporting = () => {
    const backend = useBackend();
    const documents = useDocuments();
    const { format, options } = useExportOptions();
    // resolves to false when the user has to read what went wrong
    const running = useState<Promise<boolean> | null>('export', () => null);

    const isExporting = computed(() => running.value !== null);

    const revealFile = async (path: string) => {
        try {
            await backend.reveal(path);
        } catch {
            documents.notice = { tone: 'error', text: REVEAL_ERROR, actions: [] };
        }
    };

    const write = async (
        request: Omit<ExportRequest, 'path'>,
        name: string,
        folder: string | null,
    ) => {
        const kind = request.options.format;

        documents.notice = null;

        try {
            const path = await backend.pickSavePath(name, folder, kind);

            if (!path) return true;

            await backend.exportFile({ ...request, path });
            documents.notice = {
                tone: 'info',
                text: `${kind.toUpperCase()} kaydedildi`,
                actions: [{ label: 'Klasörde göster', run: () => revealFile(path) }],
            };

            return true;
        } catch (error) {
            documents.notice = {
                tone: 'error',
                text: errorTextOf(error, EXPORT_ERRORS),
                actions: [],
            };

            return false;
        }
    };

    const exportDocument = async ({ name, path, text }: Doc, heading: string) => {
        if (running.value) return;

        const request = { text, title: withoutExtension(name), options: options.value };

        running.value = write(request, exportNameOf(name, heading), folderOf(path));
        await running.value;
        running.value = null;
    };

    return { format, running, isExporting, exportDocument };
};
