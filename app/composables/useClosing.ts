const CLOSE_ERROR = 'Pencere kapatılamadı. Yeniden dene.';
const WAITING = 'Dışa aktarma bitince pencere kapanacak.';

export const useClosing = () => {
    const backend = useBackend();
    const documents = useDocuments();
    const { settings, saveSettings } = useSettings();
    const { wake } = useQuiet();
    const { running } = useExporting();
    const isAsking = ref(false);

    const unsaved = computed(() => documents.docs.filter(isDirty));

    let isClosing = false;

    const closeWindow = async () => {
        if (running.value) {
            documents.notice = { tone: 'info', text: WAITING, actions: [] };

            if (!(await running.value)) return;
        }

        // old settings are better than a window that cannot be closed
        await saveSettings().catch(() => null);

        if (!isClosing) return;
        // written while it was waiting
        if (unsaved.value.length) return requestClose();

        try {
            await backend.window.destroy();
        } catch {
            documents.notice = { tone: 'error', text: CLOSE_ERROR, actions: [] };
        }
    };

    const requestClose = async (): Promise<void> => {
        isClosing = true;

        if (!unsaved.value.length) return closeWindow();

        wake();
        isAsking.value = true;
        await backend.window.focus();
    };

    const cancelClose = () => {
        isClosing = false;
        isAsking.value = false;
    };

    const saveAndClose = async () => {
        isAsking.value = false;

        if (await documents.saveAll()) await closeWindow();
    };

    const discardAndClose = async () => {
        const { lastFile } = settings.value;

        isAsking.value = false;
        await documents.discardAll();
        // only its changes are gone, it opens again at the next start
        settings.value.lastFile = lastFile;
        await closeWindow();
    };

    return { isAsking, unsaved, requestClose, cancelClose, saveAndClose, discardAndClose };
};
