<template>
    <div ref="host" class="editor-pane" />
</template>

<script setup lang="ts">
import { createEditor } from '~/editor/setup';
import type { EditorHandle } from '~/editor/setup';
import type { Stats } from '~/editor/stats';

const { id, text } = defineProps<{ id: string; text: string }>();

const emit = defineEmits<{
    change: [id: string, text: string];
    stats: [stats: Stats];
    openLink: [url: string];
}>();

const host = useTemplateRef('host');

let editor: EditorHandle;

watch([() => id, () => text], () => editor.show(id, text));

onMounted(() => {
    editor = createEditor(host.value!, {
        onChange: (changedId, changedText) => emit('change', changedId, changedText),
        onStats: (stats) => emit('stats', stats),
        onOpenLink: (url) => emit('openLink', url),
    });
    editor.show(id, text);
});

onBeforeUnmount(() => editor.destroy());

defineExpose({
    goTo: (pos: number) => editor.goTo(pos),
    focus: () => editor.focus(),
    forget: (forgottenId: string) => editor.forget(forgottenId),
});
</script>

<style scoped>
.editor-pane {
    height: 100%;
    font: var(--document-font);
}
</style>
