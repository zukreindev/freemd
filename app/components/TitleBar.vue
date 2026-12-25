<template>
    <header class="title-bar" data-tauri-drag-region>
        <button
            type="button"
            class="sidebar-toggle"
            aria-label="Kenar çubuğunu aç veya kapat"
            :aria-expanded="isSidebarOpen"
            @click="isSidebarOpen = !isSidebarOpen"
        >
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                <rect x="2" y="3" width="14" height="12" rx="2.5" />
                <path d="M7 3v12" />
            </svg>
        </button>
        <div class="title" data-tauri-drag-region>
            <FileMenu :name="name" @pick="(command) => emit('pick', command)" />
            <DirtyDot v-if="isUnsaved" />
        </div>
        <WindowButtons />
    </header>
</template>

<script setup lang="ts">
import type { FileCommand } from '~/utils/commands';

const { name, isUnsaved } = defineProps<{ name: string; isUnsaved: boolean }>();

const isSidebarOpen = defineModel<boolean>('sidebarOpen', { required: true });

const emit = defineEmits<{ pick: [command: FileCommand] }>();
</script>

<style scoped>
.title-bar {
    display: flex;
    align-items: center;
    min-width: 0;
    padding-left: 60px;
}

/* above the sidebar, which opens under it */
.title-bar,
.sidebar-toggle {
    z-index: 2;
}

.sidebar-toggle {
    position: absolute;
    top: 0;
    left: 6px;
    display: grid;
    place-items: center;
    width: 44px;
    height: var(--titlebar-height);
    border-radius: 8px;

    &:hover {
        background: var(--wash);
    }

    & svg {
        fill: none;
        stroke: currentColor;
        stroke-width: 1.4;
    }
}

/* the padding is what the window buttons take more than the sidebar button */
.title {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-width: 0;
    height: 100%;
    padding-left: 78px;
    color: var(--mute);
}

/* the open sidebar covers the title here, but not its own button */
@media (max-width: 720px) {
    .title-bar {
        z-index: auto;
    }
}
</style>
