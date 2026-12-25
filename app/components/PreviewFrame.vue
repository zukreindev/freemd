<template>
    <div class="preview-frame">
        <iframe
            v-for="page in pages"
            :key="page.id"
            :class="{ 'is-loading': page.id > loadedId, 'is-paged': page.isPaged }"
            sandbox=""
            scrolling="no"
            :srcdoc="page.html"
            inert
            @load="loadedId = page.id"
        />
    </div>
</template>

<script setup lang="ts">
const { html, isPaged } = defineProps<{ html: string; isPaged: boolean }>();

// the last page stays under the new one: a loaded frame is empty until its first paint, which
// nothing tells
const pages = ref<{ id: number; html: string; isPaged: boolean }[]>([]);
const loadedId = ref(0);

let lastId = 0;

watch(
    () => html,
    (newHtml) => {
        if (!newHtml) return;

        const shown = pages.value.filter(({ id }) => id === loadedId.value);

        pages.value = [...shown, { id: ++lastId, html: newHtml, isPaged }];
    },
    { immediate: true },
);
</script>

<style scoped>
.preview-frame,
iframe {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
}

.preview-frame {
    isolation: isolate;
}

iframe {
    border: 0;

    &.is-loading {
        z-index: -1;
    }

    /* the page itself divides by this again, see `pdf_page` in Rust */
    &.is-paged {
        width: 800%;
        height: 800%;
    }
}
</style>
