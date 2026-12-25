import type { ExportOptions, Margins, PdfOptions } from './backend';
import { UNTITLED, withoutExtension } from './documents';

const PAPERS_MM = {
    a4: { width: 210, height: 297 },
    a5: { width: 148, height: 210 },
    letter: { width: 216, height: 279 },
};
const FORBIDDEN_IN_NAMES = /[\\/:*?"<>|]|(?!\s)\p{Cc}/gu;
const PX_PER_INCH = 96;
const MM_PER_INCH = 25.4;
const LAYOUT_STEPS_PER_PX = 64;
// the save dialog refuses names over 255 units, a letter may take two of them
const NAME_LENGTH = 100;

export type ExportFormat = ExportOptions['format'];
export type PageSize = { width: number; height: number };

export const HTML_PAGE: PageSize = { width: 1100, height: 760 };

export const MARGIN_PRESETS: Record<ExportFormat, { label: string; size: number }[]> = {
    pdf: [
        { label: 'Dar', size: 12 },
        { label: 'Normal', size: 20 },
        { label: 'Geniş', size: 32 },
    ],
    html: [
        { label: 'Dar', size: 24 },
        { label: 'Normal', size: 48 },
        { label: 'Geniş', size: 96 },
    ],
};

export const pdfPageOf = ({ paper, landscape }: PdfOptions): PageSize => {
    const { width, height } = PAPERS_MM[paper];

    return landscape ? { width: height, height: width } : { width, height };
};

export const marginLimitOf = (size: number) => Math.floor((size * 2) / 5);

export const evenMargins = (size: number): Margins => ({
    top: size,
    right: size,
    bottom: size,
    left: size,
});

export const fitMargins = (
    { top, right, bottom, left }: Margins,
    { width, height }: PageSize,
): Margins => {
    const fit = (margin: number, size: number) =>
        Math.min(Math.max(Math.round(margin), 0), marginLimitOf(size));

    return {
        top: fit(top, height),
        right: fit(right, width),
        bottom: fit(bottom, height),
        left: fit(left, width),
    };
};

export const mmToPx = (size: number) => (size * PX_PER_INCH) / MM_PER_INCH;

// the exact pixels that print has between the margins, a preview of another size breaks other lines
export const printAreaOf = (
    { width, height }: PageSize,
    { top, right, bottom, left }: Margins,
): PageSize => {
    const toSteps = (size: number) => mmToPx(size) * LAYOUT_STEPS_PER_PX;
    const between = (size: number, before: number, after: number) => {
        const margins = Math.floor(toSteps(before)) + Math.floor(toSteps(after));

        return Math.ceil((Math.round(toSteps(size)) - margins) / LAYOUT_STEPS_PER_PX);
    };

    return { width: between(width, left, right), height: between(height, top, bottom) };
};

export const exportNameOf = (name: string, heading: string) => {
    if (name !== UNTITLED) return withoutExtension(name);

    const allowed = heading.replaceAll(FORBIDDEN_IN_NAMES, '').replaceAll(/\s+/g, ' ').trim();
    const letters = [...allowed].slice(0, NAME_LENGTH);

    return letters.join('').replace(/[\s.]+$/, '') || UNTITLED;
};
