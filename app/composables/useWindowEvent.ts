export const useWindowEvent = <K extends keyof WindowEventMap>(
    type: K,
    handler: (event: WindowEventMap[K]) => void,
    options?: AddEventListenerOptions,
) => {
    onMounted(() => window.addEventListener(type, handler, options));
    onBeforeUnmount(() => window.removeEventListener(type, handler, options));
};
