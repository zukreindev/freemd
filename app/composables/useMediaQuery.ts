export const useMediaQuery = (query: string) =>
    useState(`media ${query}`, () => {
        const list = window.matchMedia(query);
        const isMatching = ref(list.matches);

        list.addEventListener('change', () => {
            isMatching.value = list.matches;
        });

        return isMatching;
    });
