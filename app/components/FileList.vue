<template>
    <ul v-if="otherDocs.length" class="side-list other-docs">
        <li v-for="doc in otherDocs" :key="doc.id">
            <SideRow
                :label="withoutExtension(doc.name)"
                :title="doc.name"
                :is-current="doc.id === documents.currentId"
                @click="handleShow(doc.id)"
            >
                <DirtyDot v-if="isDirty(doc)" />
            </SideRow>
        </li>
    </ul>
    <SideRow v-if="!settings.lastFolder" label="Klasör aç" @click="emit('openFolder')" />
    <p v-else-if="!rows.length" class="side-empty">Bu klasörde Markdown dosyası yok</p>
    <FolderTree
        v-else
        :rows="rows"
        :current-path="currentPath"
        :unsaved-paths="unsavedPaths"
        @pick="handlePick"
    />
</template>

<script setup lang="ts">
import type { FolderRow } from '~/composables/useFolder';
import type { Doc } from '~/utils/documents';

const emit = defineEmits<{ opened: []; openFolder: [] }>();

const documents = useDocuments();
const { settings } = useSettings();
const { rows, toggleFolder } = useFolder();

const currentPath = computed(
    () => documents.docs.find(({ id }) => id === documents.currentId)!.path,
);
const unsavedPaths = computed(() => documents.docs.filter(isDirty).map(({ path }) => path));

const isInTree = ({ path }: Doc) =>
    rows.value.some(
        (row) =>
            row.path === path || (row.isDir && !row.isOpen && path?.startsWith(`${row.path}\\`)),
    );

const otherDocs = computed(() => documents.docs.filter((doc) => !isInTree(doc)));

const handleShow = (id: string) => {
    documents.currentId = id;
    emit('opened');
};

const handlePick = async ({ path, isDir }: FolderRow) => {
    if (isDir) return toggleFolder(path);

    await documents.open(path);
    emit('opened');
};
</script>

<style scoped>
.other-docs:not(:last-child) {
    margin-bottom: 14px;
}
</style>
