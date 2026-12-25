import type { ExportOptions, HtmlOptions, Margins, PdfOptions } from '~/utils/backend';
import type { ExportFormat, PageSize } from '~/utils/export';

const withFittingMargins = <T extends { margins: Margins }>(options: T, page: PageSize): T => ({
    ...options,
    margins: fitMargins(options.margins, page),
});

export const useExportOptions = () => {
    const { settings } = useSettings();
    const format = useState<ExportFormat>('exportFormat', () => 'pdf');

    const pdf = computed({
        get: () =>
            withFittingMargins(settings.value.exportPdf, pdfPageOf(settings.value.exportPdf)),
        set: (options: PdfOptions) => {
            settings.value.exportPdf = withFittingMargins(options, pdfPageOf(options));
        },
    });

    const html = computed({
        get: () => withFittingMargins(settings.value.exportHtml, HTML_PAGE),
        set: (options: HtmlOptions) => {
            settings.value.exportHtml = withFittingMargins(options, HTML_PAGE);
        },
    });

    const options = computed((): ExportOptions =>
        format.value === 'pdf'
            ? { format: 'pdf', ...pdf.value }
            : { format: 'html', ...html.value },
    );

    const page = computed(() => (format.value === 'pdf' ? pdfPageOf(pdf.value) : HTML_PAGE));

    const margins = computed({
        get: () => options.value.margins,
        set: (value: Margins) => {
            if (format.value === 'pdf') pdf.value = { ...pdf.value, margins: value };
            else html.value = { ...html.value, margins: value };
        },
    });

    return { format, pdf, html, options, page, margins };
};
