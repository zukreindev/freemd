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
// columns break like pages do, the first one is the first page. a frame can be a pixel off on a
// scaled display, and one pixel breaks other lines: it is 8 times too large, the page divides again
const PAGED_STYLE =
    '<style>body{width:round(12.5vw,1px);height:round(12.5vh,1px);columns:1;column-fill:auto}</style>';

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
        const page = isPaged ? newHtml + PAGED_STYLE : newHtml;

        pages.value = [...shown, { id: ++lastId, html: page, isPaged }];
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

    &.is-paged {
        width: 800%;
        height: 800%;
    }
}
</style>
