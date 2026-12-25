const isInText = ({ target }: Event) =>
    (target as Element).closest('[contenteditable="true"], input') !== null;

// a page that reloads or leaves loses the text on it
export default defineNuxtPlugin(() => {
    const blockDrag = (event: DragEvent) => {
        const { types } = event.dataTransfer!;

        if (isInText(event) && !types.includes('Files')) return;

        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer!.dropEffect = 'none';
    };

    // before the editor, which would insert the content of a file
    window.addEventListener('dragover', blockDrag, true);
    window.addEventListener('drop', blockDrag, true);
    window.addEventListener('contextmenu', (event) => {
        if (!isInText(event)) event.preventDefault();
    });
});
