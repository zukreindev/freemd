export const useSidebar = () => {
    const { settings } = useSettings();
    const isNarrow = useMediaQuery('(max-width: 720px)');
    const isOverlayOpen = ref(false);

    const isSidebarOpen = computed({
        get: () => (isNarrow.value ? isOverlayOpen.value : settings.value.sidebarOpen),
        set: (isOpen) => {
            if (isNarrow.value) isOverlayOpen.value = isOpen;
            else settings.value.sidebarOpen = isOpen;
        },
    });

    const closeOverlay = () => {
        isOverlayOpen.value = false;
    };

    watch(isNarrow, closeOverlay);

    return { isSidebarOpen, closeOverlay };
};
