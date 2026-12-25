use std::fs::File;
use std::io::Write;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

use tauri::async_runtime::{Receiver, Sender, channel};
use tauri::webview::{PageLoadEvent, PlatformWebview};
use tauri::{AppHandle, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tempfile::TempPath;
use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2_7, ICoreWebView2Environment6};
use webview2_com::{
    CallDevToolsProtocolMethodCompletedHandler, PrintToPdfCompletedHandler,
    ProcessFailedEventHandler,
};
use windows_core::{HSTRING, Interface};

use super::{ExportOptions, PdfOptions, clamp, paper_mm};
use crate::error::{AppError, describe};
use crate::files;

const MM_PER_INCH: f64 = 25.4;

// all of them, the font of the page numbers may not be on the page itself
const LOAD_FONTS: &str = r#"{
    "expression": "Promise.all(Array.from(document.fonts, (font) => font.load())).then((fonts) => fonts.length > 0)",
    "awaitPromise": true
}"#;
const FONTS_LOADED: &str = r#""value":true"#;

static WINDOWS: AtomicUsize = AtomicUsize::new(0);

type Step = Result<(), AppError>;

pub async fn write_pdf(
    app: &AppHandle,
    html: String,
    options: &PdfOptions,
    out: &Path,
) -> Result<(), AppError> {
    let document = write_document(&html)?;
    let pdf = files::temp_beside(out)?.into_temp_path();
    let (done, mut steps) = channel(2);
    let window = open_hidden(app, &document, done.clone())?;

    let printed = print(&window, &done, &mut steps, *options, &pdf).await;
    window.destroy().map_err(AppError::other)?;
    printed?;

    File::options()
        .write(true)
        .open(&pdf)
        .and_then(|file| file.sync_all())
        .map_err(AppError::at(out))?;

    files::put(out, pdf)
}

fn write_document(html: &str) -> Result<TempPath, AppError> {
    let mut file = tempfile::Builder::new()
        .suffix(".html")
        .tempfile()
        .map_err(AppError::other)?;
    file.as_file_mut()
        .write_all(html.as_bytes())
        .map_err(|error| AppError::other(describe(&error)))?;

    Ok(file.into_temp_path())
}

// a page from a file may not call commands, one from a protocol of the app could
fn open_hidden(
    app: &AppHandle,
    document: &Path,
    done: Sender<Step>,
) -> Result<WebviewWindow, AppError> {
    let label = format!("export-{}", WINDOWS.fetch_add(1, Ordering::Relaxed));
    let url = Url::from_file_path(document).map_err(|()| AppError::other(document.display()))?;
    let is_opened = AtomicBool::new(false);
    let is_loaded = AtomicBool::new(false);

    WebviewWindowBuilder::new(app, label, WebviewUrl::External(url))
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .disable_javascript()
        .on_navigation(move |_| !is_opened.swap(true, Ordering::Relaxed))
        .on_page_load(move |_, page| {
            // a blocked navigation finishes too, it must not count as the next step
            if page.event() == PageLoadEvent::Finished && !is_loaded.swap(true, Ordering::Relaxed) {
                let _ = done.try_send(Ok(()));
            }
        })
        .build()
        .map_err(AppError::other)
}

async fn print(
    window: &WebviewWindow,
    done: &Sender<Step>,
    steps: &mut Receiver<Step>,
    options: PdfOptions,
    pdf: &Path,
) -> Step {
    let pdf = HSTRING::from(pdf);

    start(window, done, watch_crashes)?;
    finish(steps).await?;
    start(window, done, load_fonts)?;
    finish(steps).await?;
    start(window, done, move |webview, done| {
        print_to_pdf(webview, done, options, &pdf)
    })?;
    finish(steps).await
}

fn start<F>(window: &WebviewWindow, done: &Sender<Step>, step: F) -> Result<(), AppError>
where
    F: FnOnce(&PlatformWebview, Sender<Step>) -> windows_core::Result<()> + Send + 'static,
{
    let done = done.clone();

    window
        .with_webview(move |webview| {
            if let Err(error) = step(&webview, done.clone()) {
                let _ = done.try_send(Err(AppError::other(error)));
            }
        })
        .map_err(AppError::other)
}

async fn finish(steps: &mut Receiver<Step>) -> Step {
    steps
        .recv()
        .await
        .unwrap_or_else(|| Err(AppError::other("Dışa aktarma penceresi kapandı.")))
}

// SAFETY for all three: with_webview runs them on the thread that owns these objects

fn watch_crashes(webview: &PlatformWebview, done: Sender<Step>) -> windows_core::Result<()> {
    let on_failure = ProcessFailedEventHandler::create(Box::new(move |_, _| {
        let _ = done.try_send(Err(AppError::other("Dışa aktarma penceresi çöktü.")));
        Ok(())
    }));

    unsafe {
        webview
            .controller()
            .CoreWebView2()?
            .add_ProcessFailed(&on_failure, &mut 0)
    }
}

fn load_fonts(webview: &PlatformWebview, done: Sender<Step>) -> windows_core::Result<()> {
    let on_loaded =
        CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |result, json| {
            let _ = done.try_send(match result {
                Ok(()) if json.contains(FONTS_LOADED) => Ok(()),
                Ok(()) => Err(AppError::other("Yazı tipleri yüklenemedi.")),
                Err(error) => Err(AppError::other(error)),
            });
            Ok(())
        }));

    unsafe {
        webview
            .controller()
            .CoreWebView2()?
            .CallDevToolsProtocolMethod(
                &HSTRING::from("Runtime.evaluate"),
                &HSTRING::from(LOAD_FONTS),
                &on_loaded,
            )
    }
}

fn print_to_pdf(
    webview: &PlatformWebview,
    done: Sender<Step>,
    options: PdfOptions,
    pdf: &HSTRING,
) -> windows_core::Result<()> {
    let (width, height) = paper_mm(options.paper, options.landscape);
    let margins = clamp(options.margins, &ExportOptions::Pdf(options));
    let inches = |mm: u16| f64::from(mm) / MM_PER_INCH;
    let on_printed = PrintToPdfCompletedHandler::create(Box::new(move |result, is_written| {
        let _ = done.try_send(match result {
            Ok(()) if is_written => Ok(()),
            Ok(()) => Err(AppError::other("PDF yazılamadı.")),
            Err(error) => Err(AppError::other(error)),
        });
        Ok(())
    }));

    unsafe {
        let settings = webview
            .environment()
            .cast::<ICoreWebView2Environment6>()?
            .CreatePrintSettings()?;
        settings.SetPageWidth(inches(width))?;
        settings.SetPageHeight(inches(height))?;
        settings.SetMarginTop(inches(margins.top))?;
        settings.SetMarginRight(inches(margins.right))?;
        settings.SetMarginBottom(inches(margins.bottom))?;
        settings.SetMarginLeft(inches(margins.left))?;
        settings.SetShouldPrintBackgrounds(true)?;
        settings.SetShouldPrintHeaderAndFooter(false)?;

        webview
            .controller()
            .CoreWebView2()?
            .cast::<ICoreWebView2_7>()?
            .PrintToPdf(pdf, &settings, &on_printed)
    }
}
