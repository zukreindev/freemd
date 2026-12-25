export const useWindowEvent = <K extends keyof WindowEventMap>(
    type: K,
    handler: (event: WindowEventMap[K]) => void,
) => {
    onMounted(() => window.addEventListener(type, handler));
    onBeforeUnmount(() => window.removeEventListener(type, handler));
};
