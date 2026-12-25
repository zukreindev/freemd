<template>
    <nav class="side-bar" aria-label="Kenar çubuğu" data-tauri-drag-region>
        <div class="tabs">
            <button
                v-for="{ id, label } in TABS"
                :key="id"
                type="button"
                :aria-pressed="tab === id"
                @click="tab = id"
            >
                {{ label }}
            </button>
        </div>
        <div class="content">
            <slot />
        </div>
    </nav>
</template>

<script setup lang="ts">
import type { Settings } from '~/utils/backend';

const TABS = [
    { id: 'files', label: 'Dosyalar' },
    { id: 'outline', label: 'Anahat' },
] as const;

const tab = defineModel<Settings['sidebarTab']>('tab', { required: true });
</script>

<style scoped>
.side-bar {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    width: var(--sidebar-width);
    padding: 52px 10px 10px;
    background: var(--wash);
}

.tabs {
    display: flex;
    gap: 4px;
    padding-bottom: 10px;

    & button {
        height: 44px;
        padding: 0 12px;
        color: var(--mute);
        font-weight: 450;

        &[aria-pressed='true'] {
            color: var(--ink);
            font-weight: 650;
        }
    }
}

.content {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    scrollbar-width: thin;
    scrollbar-color: var(--line) transparent;
}

.content :deep(.side-list) {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.content :deep(.side-empty) {
    margin: 0;
    padding: 8px 12px;
    color: var(--mute);
}
</style>
