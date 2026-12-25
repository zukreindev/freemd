const CLOSE_ERROR = 'Pencere kapatılamadı. Yeniden dene.';

export const useClosing = () => {
    const backend = useBackend();
    const documents = useDocuments();
    const { settings, saveSettings } = useSettings();
    const { wake } = useQuiet();
    const isAsking = ref(false);

    const unsaved = computed(() => documents.docs.filter(isDirty));

    const closeWindow = async () => {
        // old settings are better than a window that cannot be closed
        await saveSettings().catch(() => null);

        try {
            await backend.window.destroy();
        } catch {
            documents.notice = { tone: 'error', text: CLOSE_ERROR, actions: [] };
        }
    };

    const requestClose = async () => {
        if (!unsaved.value.length) return closeWindow();

        wake();
        isAsking.value = true;
        await backend.window.focus();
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

    return { isAsking, unsaved, requestClose, saveAndClose, discardAndClose };
};
