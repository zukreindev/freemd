<template>
    <div class="side-list" role="tree" aria-label="Klasör" @keydown="handleKeydown">
        <SideRow
            v-for="row in rows"
            :key="row.path"
            role="treeitem"
            :label="labelOf(row)"
            :title="row.name"
            :level="row.level"
            :is-current="row.path === currentPath"
            :aria-level="row.level"
            :aria-expanded="row.isDir ? row.isOpen : undefined"
            :tabindex="row.path === tabStop ? 0 : -1"
            @focus="focusedPath = row.path"
            @click="emit('pick', row)"
        >
            <ChevronIcon v-if="row.isDir" :class="['folder-mark', { 'is-open': row.isOpen }]" />
            <DirtyDot v-if="unsavedPaths.includes(row.path)" />
        </SideRow>
    </div>
</template>

<script setup lang="ts">
import type { FolderRow } from '~/composables/useFolder';

const { rows, currentPath, unsavedPaths } = defineProps<{
    rows: FolderRow[];
    currentPath: string | null;
    unsavedPaths: (string | null)[];
}>();

const emit = defineEmits<{ pick: [row: FolderRow] }>();

const focusedPath = ref('');

// the whole tree is one stop for the tab key
const tabStop = computed(
    () =>
        [focusedPath.value, currentPath].find((path) => rows.some((row) => row.path === path)) ??
        rows[0]?.path,
);

const labelOf = ({ name, isDir }: FolderRow) => (isDir ? name : withoutExtension(name));

const handleKeydown = (event: KeyboardEvent) => {
    const index = rows.findIndex(({ path }) => path === tabStop.value);
    const row = rows[index]!;
    const parent = rows.findLastIndex(({ level }, i) => i < index && level < row.level);
    const canToggle = row.isDir && row.isOpen === (event.key === 'ArrowLeft');
    const targets: Record<string, number> = {
        ArrowDown: index + 1,
        ArrowUp: index - 1,
        ArrowRight: row.isOpen && rows[index + 1]?.level === row.level + 1 ? index + 1 : index,
        ArrowLeft: parent,
        Home: 0,
        End: rows.length - 1,
    };

    if (!(event.key in targets)) return;

    event.preventDefault();

    if (canToggle && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
        emit('pick', row);
        return;
    }

    const items = (event.currentTarget as HTMLElement).children;

    (items[targets[event.key]!] as HTMLElement | undefined)?.focus();
};
</script>

<style scoped>
.folder-mark {
    rotate: -90deg;

    &.is-open {
        rotate: none;
    }
}
</style>
