<template>
    <div class="window-buttons">
        <button type="button" aria-label="Simge durumuna küçült" @click="appWindow.minimize()">
            <svg width="10" height="10" aria-hidden="true"><path d="M0 5.5h10" /></svg>
        </button>
        <button
            type="button"
            :aria-label="isMaximized ? 'Önceki boyuta getir' : 'Ekranı kapla'"
            @click="appWindow.toggleMaximize()"
        >
            <svg width="10" height="10" aria-hidden="true">
                <template v-if="isMaximized">
                    <rect x=".5" y="2.5" width="7" height="7" rx="1.5" />
                    <path d="M2.5 .5h5a2 2 0 0 1 2 2v5" />
                </template>
                <rect v-else x=".5" y=".5" width="9" height="9" rx="1.5" />
            </svg>
        </button>
        <button type="button" class="close" aria-label="Kapat" @click="appWindow.close()">
            <svg width="10" height="10" aria-hidden="true"><path d="M.5.5l9 9M9.5.5l-9 9" /></svg>
        </button>
    </div>
</template>

<script setup lang="ts">
const { window: appWindow } = useBackend();

const isMaximized = ref(false);

const readState = async () => {
    isMaximized.value = await appWindow.isMaximized();
};

useWindowEvent('resize', readState);
onMounted(readState);
</script>

<style scoped>
.window-buttons {
    display: flex;
    flex: none;
}

button {
    display: grid;
    place-items: center;
    width: 46px;
    height: var(--titlebar-height);

    &:hover {
        background: var(--wash);
    }

    &.close:hover {
        background: var(--close);
        color: var(--on-close);
    }
}

svg {
    fill: none;
    stroke: currentColor;
}
</style>
