<template>
    <div ref="stage" class="margin-preview" :style="{ '--ratio': page.height / page.width }">
        <MarginBox
            v-for="{ side, label, dimension } in SIDES"
            :key="side"
            :class="`box-${side}`"
            :model-value="margins[side]"
            :label="label"
            :max="marginLimitOf(page[dimension])"
            :unit="unit"
            @update:model-value="(size) => setMargin(side, size)"
            @focusin="focusedSide = side"
            @focusout="focusedSide = null"
        />
        <div
            :class="['page', { 'is-paper': unit === 'mm' }]"
            :style="{
                width: `${toPx(page.width) * scale}px`,
                height: `${toPx(page.height) * scale}px`,
            }"
        >
            <div class="sheet" :style="sheetStyle">
                <div class="text-area" :style="textAreaStyle">
                    <PreviewFrame :html="html" :is-paged="unit === 'mm'" />
                </div>
                <div v-if="hasNumber" class="number" :style="numberStyle">1</div>
            </div>
            <div
                v-for="{ side, dimension } in SIDES"
                :key="side"
                :class="['line', { 'is-active': side === activeSide }]"
                :style="{ [side]: `${(margins[side] / page[dimension]) * 100}%` }"
                :data-side="side"
                aria-hidden="true"
                @pointerdown.left="handlePointerDown($event, side)"
                @pointermove="handlePointerMove"
                @lostpointercapture="drag = null"
            />
        </div>
    </div>
</template>

<script setup lang="ts">
import type { Margins } from '~/utils/backend';
import type { PageSize } from '~/utils/export';

const SIDES = [
    { side: 'top', label: 'Üst', dimension: 'height' },
    { side: 'left', label: 'Sol', dimension: 'width' },
    { side: 'right', label: 'Sağ', dimension: 'width' },
    { side: 'bottom', label: 'Alt', dimension: 'height' },
] as const;
// what the boxes around the page take
const BOXES_WIDTH = 184;
const BOXES_HEIGHT = 176;

type Side = keyof Margins;
type Drag = { side: Side; before: Margins; x: number; y: number };

const { html, page, unit, hasNumber } = defineProps<{
    html: string;
    page: PageSize;
    unit: 'mm' | 'px';
    hasNumber: boolean;
}>();

const margins = defineModel<Margins>('margins', { required: true });

const stage = useTemplateRef('stage');

const room = ref({ width: 0, height: 0 });
const pixelRatio = ref(1);
const drag = shallowRef<Drag | null>(null);
const focusedSide = ref<Side | null>(null);

const toPx = (size: number) => (unit === 'mm' ? mmToPx(size) : size);

const scale = computed(() => {
    const width = (room.value.width - BOXES_WIDTH) / toPx(page.width);
    const height = (room.value.height - BOXES_HEIGHT) / toPx(page.height);

    return Math.max(Math.min(width, height), 0);
});

const activeSide = computed(() => drag.value?.side ?? focusedSide.value);

// text is laid out as on a display without scaling, which is how print does it: the widths of
// words are rounded to the pixels of the display, enough to break some lines elsewhere
const sheetStyle = computed(() => ({
    width: `${toPx(page.width)}px`,
    height: `${toPx(page.height)}px`,
    zoom: 1 / pixelRatio.value,
    scale: scale.value * pixelRatio.value,
}));

const textAreaStyle = computed(() => {
    const { top, right, bottom, left } = margins.value;
    const { width, height } =
        unit === 'mm'
            ? printAreaOf(page, margins.value)
            : { width: page.width - left - right, height: page.height - top - bottom };

    return {
        width: `${width}px`,
        height: `${height}px`,
        translate: `${toPx(left)}px ${toPx(top)}px`,
    };
});

const numberStyle = computed(() => {
    const { right, bottom, left } = margins.value;

    return { right: `${toPx(right)}px`, left: `${toPx(left)}px`, height: `${toPx(bottom)}px` };
});

const setMargin = (side: Side, size: number) => {
    margins.value = fitMargins({ ...margins.value, [side]: size }, page);
};

const handlePointerDown = (event: PointerEvent, side: Side) => {
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    drag.value = { side, before: margins.value, x: event.clientX, y: event.clientY };
};

const handlePointerMove = ({ clientX, clientY }: PointerEvent) => {
    if (!drag.value) return;

    const { side, before, x, y } = drag.value;
    const moved = { top: clientY - y, right: x - clientX, bottom: y - clientY, left: clientX - x };

    setMargin(side, before[side] + moved[side] / (toPx(1) * scale.value));
};

// before the screen sees the key, which would close it
useWindowEvent(
    'keydown',
    (event) => {
        if (event.key !== 'Escape' || !drag.value) return;

        event.preventDefault();
        margins.value = drag.value.before;
        drag.value = null;
    },
    { capture: true },
);

const observer = new ResizeObserver(([entry]) => {
    room.value = entry!.contentRect;
    pixelRatio.value = window.devicePixelRatio;
});

// this box also changes when only the scaling of the display does
onMounted(() => observer.observe(stage.value!, { box: 'device-pixel-content-box' }));
onBeforeUnmount(() => observer.disconnect());
</script>

<style scoped>
.margin-preview {
    display: grid;
    grid-template: 72px auto 72px / 84px auto 84px;
    place-content: center;
    height: 100%;
}

.box-top,
.box-bottom {
    grid-column: 2;
    grid-auto-flow: column;
    gap: 8px;
}

.box-left,
.box-right {
    grid-row: 2;
}

.box-right {
    grid-column: 3;
}

.box-bottom {
    grid-row: 3;
}

/* the page keeps its daytime colors */
.page {
    position: relative;
    grid-area: 2 / 2;
    overflow: hidden;
    border-radius: 10px;
    background: var(--bg);
    box-shadow: var(--page-shadow);
    color-scheme: light;

    &.is-paper {
        border-radius: 2px;
    }
}

.sheet {
    position: absolute;
    transform-origin: 0 0;
}

.text-area {
    position: relative;
    overflow: hidden;
}

.number {
    position: absolute;
    bottom: 0;
    display: grid;
    /* like in the PDF, a number that is too high leaves the page at the bottom */
    place-items: safe center center;
    color: var(--mute);
    font: 13px / 1 var(--font-text);
}

.line {
    position: absolute;
    touch-action: none;

    &::after {
        content: '';
        position: absolute;
        background: var(--accent);
        opacity: 0.4;
    }

    &:hover::after,
    &.is-active::after {
        opacity: 1;
    }

    &:is([data-side='left'], [data-side='right']) {
        top: 0;
        bottom: 0;
        width: 28px;
        margin-inline: -14px;
        cursor: ew-resize;

        &::after {
            inset: 0 auto 0 13px;
            width: 1px;
        }
    }

    &:is([data-side='top'], [data-side='bottom']) {
        right: 0;
        left: 0;
        height: 28px;
        margin-block: -14px;
        cursor: ns-resize;

        &::after {
            inset: 13px 0 auto;
            height: 1px;
        }
    }
}

/* as high as the page gets in that width, the sizes are those of the script */
@media (max-width: 720px) {
    .margin-preview {
        height: calc(176px + min(420px, (100vw - 184px) * var(--ratio)));
    }
}
</style>
