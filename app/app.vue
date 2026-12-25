<template>
    <template v-if="current">
        <div
            :class="['shell', { 'is-quiet': quiet }]"
            :inert="screen === 'export'"
            @mousemove="handleMouseMove"
        >
            <TitleBar
                v-model:sidebar-open="isSidebarOpen"
                class="fading"
                :name="current.name"
                :is-unsaved="isDirty(current)"
                @pick="handlePick"
                @focusin="wake"
                @mousedown.prevent
            />
            <SideBar
                v-if="isSidebarOpen"
                v-model:tab="settings.sidebarTab"
                class="fading side"
                @focusin="wake"
            >
                <FileList
                    v-if="settings.sidebarTab === 'files'"
                    @opened="handleOpened"
                    @open-folder="run('openFolder')"
                />
                <OutlineList
                    v-else
                    :headings="stats.headings"
                    :active="stats.active"
                    @go="handleGoTo"
                />
            </SideBar>
            <NoticeBar
                v-if="documents.notice && screen === 'editor'"
                class="notice"
                :notice="documents.notice"
            />
            <main @pointerdown="closeOverlay">
                <EditorPane
                    :id="current.id"
                    ref="pane"
                    :text="current.text"
                    @change="documents.setText"
                    @stats="stats = $event"
                    @open-link="handleOpenLink"
                    @beforeinput="handleBeforeInput"
                />
                <StartHints v-if="!current.path && !current.text" @pick="run" />
            </main>
            <StatusBar
                class="fading status"
                :words="stats.words"
                @focusin="wake"
                @mousedown.prevent
            />
        </div>
        <ExportScreen
            v-if="screen === 'export'"
            :doc="current"
            :heading="stats.headings[0]?.text"
            @close="closeExport"
        />
        <CloseDialog
            :open="isAsking"
            :docs="unsaved"
            @update:open="cancelClose"
            @save="saveAndClose"
            @discard="discardAndClose"
        />
    </template>
</template>

<script setup lang="ts">
import type { Stats } from '~/editor/stats';
import type { Command } from '~/utils/commands';

const SETTINGS_DELAY_MS = 500;
const TYPED = ['insertText', 'insertCompositionText'];
const LINK_ERROR = 'Bu bağlantı açılamadı.';
const EXPORT_SCREEN_COMMANDS: Command[] = ['save', 'export'];

const backend = useBackend();
const documents = useDocuments();
const { settings, loadSettings, saveSettings } = useSettings();
const { quiet, hush, wake } = useQuiet();
const { openFolder, pickFolder, refreshFolders } = useFolder();
const { isSidebarOpen, closeOverlay } = useSidebar();
const { isAsking, unsaved, requestClose, cancelClose, saveAndClose, discardAndClose } =
    useClosing();

const pane = useTemplateRef('pane');

const screen = ref<'editor' | 'export'>('editor');
const stats = ref<Stats>({ words: 0, headings: [], active: null });

const current = computed(() => documents.docs.find(({ id }) => id === documents.currentId));

let saveTimer: number | undefined;

const focusIfLost = async () => {
    await nextTick();

    if (document.activeElement === document.body) pane.value!.focus();
};

const openExport = () => {
    screen.value = 'export';
    wake();
};

const closeExport = async () => {
    // a number that is still being typed counts, like when leaving its box
    (document.activeElement as HTMLElement).blur();
    screen.value = 'editor';
    await nextTick();
    pane.value!.focus();
};

const commands: Record<Command, () => unknown> = {
    create: () => {
        documents.create();
        pane.value!.focus();
    },
    openFile: async () => {
        await documents.openPicked();
        pane.value!.focus();
    },
    openFolder: async () => {
        if (!(await pickFolder())) return;

        settings.value.sidebarTab = 'files';
        isSidebarOpen.value = true;
    },
    save: async () => {
        if (await documents.save(documents.currentId)) await refreshFolders();
    },
    saveAs: async () => {
        if (await documents.saveAs(documents.currentId)) await refreshFolders();
    },
    export: () => (screen.value === 'editor' ? openExport() : closeExport()),
    toggleSidebar: () => {
        isSidebarOpen.value = !isSidebarOpen.value;

        return focusIfLost();
    },
};

const run = (command: Command) => commands[command]();

const handlePick = (command: Command) => {
    pane.value!.focus();
    run(command);
};

const handleOpened = () => {
    closeOverlay();
    pane.value!.focus();
};

const handleGoTo = (pos: number) => {
    closeOverlay();
    pane.value!.goTo(pos);
};

const handleOpenLink = async (url: string) => {
    try {
        await backend.openLink(url);
    } catch {
        documents.notice = { tone: 'error', text: LINK_ERROR, actions: [] };
    }
};

const handleBeforeInput = ({ inputType }: InputEvent) => {
    if (TYPED.includes(inputType)) hush();
};

const handleMouseMove = ({ movementX, movementY }: MouseEvent) => {
    if (movementX || movementY) wake();
};

const handleKeydown = (event: KeyboardEvent) => {
    if (!current.value || isAsking.value || event.defaultPrevented) return;

    if (event.key === 'Escape') {
        if (screen.value === 'export') {
            closeExport();
            return;
        }

        closeOverlay();
        focusIfLost();
        return;
    }

    const command = findCommand(event);

    if (!command) return;

    event.preventDefault();

    if (event.repeat) return;
    if (screen.value === 'editor' || EXPORT_SCREEN_COMMANDS.includes(command)) run(command);
};

const openLastFolder = async () => {
    const { lastFolder } = settings.value;

    if (lastFolder) await openFolder(lastFolder);
};

const restore = async () => documents.restore(settings.value, await backend.takeLaunchPaths());

const openLaunched = async () => {
    const paths = await backend.takeLaunchPaths();

    if (!paths.length) return;

    // who opens a file wants to go on with it, unsaved text is asked for at the next close
    cancelClose();
    if (screen.value === 'export') await closeExport();
    await documents.openAll(paths);
    wake();
    handleOpened();
};

watch(
    () => settings.value.theme,
    (theme) => {
        document.documentElement.dataset.theme = theme;
    },
    { immediate: true },
);

watch(
    () => current.value?.path,
    (path = null) => {
        settings.value.lastFile = path;
    },
);

watch(
    () => current.value && JSON.stringify(settings.value),
    () => {
        window.clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => saveSettings().catch(() => null), SETTINGS_DELAY_MS);
    },
);

watch(
    () => documents.docs.map(({ id }) => id),
    (ids, oldIds) => {
        for (const id of oldIds) if (!ids.includes(id)) pane.value?.forget(id);
    },
);

// the dialog gives the focus back, but not the caret
watch(isAsking, (isOpen) => !isOpen && screen.value === 'editor' && pane.value!.focus(), {
    flush: 'post',
});

useWindowEvent('keydown', handleKeydown);
useWindowEvent('focus', () => {
    documents.checkDisk();
    refreshFolders();
});

onMounted(async () => {
    // whatever fails, the window has to come up with a page to write on
    await loadSettings().catch(() => null);
    await openLastFolder().catch(() => {
        settings.value.lastFolder = null;
    });
    await restore().catch(() => documents.create());
    await nextTick();
    pane.value!.focus();
    await backend.window.onCloseRequest(requestClose);
    await backend.onOpenPaths(openLaunched);
    // files that came before the page was listening
    await openLaunched();
    await backend.window.show();
});

onBeforeUnmount(() => window.clearTimeout(saveTimer));
</script>

<style scoped>
.shell {
    position: relative;
    display: grid;
    grid-template: var(--titlebar-height) auto minmax(0, 1fr) 44px / auto minmax(0, 1fr);
    height: 100vh;
    overflow: hidden;
    font: var(--shell-font);
    user-select: none;

    & > * {
        grid-column: 2;
    }

    & > .side {
        grid-area: 1 / 1 / -1;
    }

    & > .notice {
        grid-row: 2;
    }

    & > main {
        position: relative;
        grid-row: 3;
        user-select: text;
    }

    & > .status {
        grid-row: 4;
    }
}

.fading {
    transition: opacity 0.5s;
}

.is-quiet > .fading {
    opacity: 0;
}

.is-quiet > .side {
    opacity: 0.35;
}

@media (max-width: 720px) {
    .shell > .side {
        position: absolute;
        z-index: 1;
        inset: 0 auto 0 0;
        box-shadow: var(--overlay-shadow);
    }
}

@media (prefers-reduced-motion: reduce) {
    .fading {
        transition: none;
    }
}
</style>
