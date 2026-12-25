use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, FilePath};

use crate::access::{Access, check_link};
use crate::error::AppError;
use crate::export::{self, ExportOptions};
use crate::files::{self, Eol, FileDoc};
use crate::folder::{self, Entry};
use crate::launch::LaunchPaths;
use crate::placement;
use crate::recovery::{self, RecoveryDoc};
use crate::settings::{self, Settings, WindowBox};

const MARKDOWN: (&str, &[&str]) = ("Markdown", &folder::EXTENSIONS);

pub struct Dirs {
    pub settings: PathBuf,
    pub recovery: PathBuf,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    path: String,
    name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SaveKind {
    Md,
    Pdf,
    Html,
}

impl SaveKind {
    fn filter(&self) -> (&str, &[&str]) {
        match self {
            Self::Md => MARKDOWN,
            Self::Pdf => ("PDF", &["pdf"]),
            Self::Html => ("HTML", &["html"]),
        }
    }
}

#[tauri::command(async)]
pub fn pick_file(
    window: WebviewWindow,
    access: State<'_, Mutex<Access>>,
) -> Result<Option<FileDoc>, AppError> {
    let (name, extensions) = MARKDOWN;
    let picked = window
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter(name, extensions)
        .blocking_pick_file();
    let Some(picked) = picked.as_ref().and_then(FilePath::as_path) else {
        return Ok(None);
    };
    let path = access.lock()?.allow_file(picked)?;

    files::read(&path).map(Some)
}

#[tauri::command(async)]
pub fn pick_folder(
    window: WebviewWindow,
    access: State<'_, Mutex<Access>>,
) -> Result<Option<Folder>, AppError> {
    let picked = window
        .dialog()
        .file()
        .set_parent(&window)
        .blocking_pick_folder();
    let Some(picked) = picked.as_ref().and_then(FilePath::as_path) else {
        return Ok(None);
    };
    let path = access.lock()?.allow_folder(picked)?;

    Ok(Some(Folder {
        path: path.display().to_string(),
        name: files::name_of(&path),
    }))
}

#[tauri::command(async)]
pub fn pick_save_path(
    window: WebviewWindow,
    access: State<'_, Mutex<Access>>,
    suggested: String,
    folder: Option<String>,
    kind: SaveKind,
) -> Result<Option<String>, AppError> {
    let (name, extensions) = kind.filter();
    let mut dialog = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_file_name(suggested)
        .add_filter(name, extensions);
    if let Some(folder) = folder {
        dialog = dialog.set_directory(folder);
    }

    let picked = dialog.blocking_save_file();
    let Some(picked) = picked.as_ref().and_then(FilePath::as_path) else {
        return Ok(None);
    };
    let path = access.lock()?.allow_file(picked)?;

    Ok(Some(path.display().to_string()))
}

#[tauri::command(async)]
pub fn read_file(access: State<'_, Mutex<Access>>, path: String) -> Result<FileDoc, AppError> {
    let path = access.lock()?.check(Path::new(&path))?;

    files::read(&path)
}

#[tauri::command(async)]
pub fn file_version(
    access: State<'_, Mutex<Access>>,
    path: String,
) -> Result<Option<String>, AppError> {
    let path = access.lock()?.check(Path::new(&path))?;

    files::version(&path)
}

#[tauri::command(async)]
pub fn save_file(
    access: State<'_, Mutex<Access>>,
    path: String,
    text: String,
    eol: Eol,
    bom: bool,
    expected: Option<String>,
) -> Result<String, AppError> {
    let path = access.lock()?.check(Path::new(&path))?;

    files::save(&path, &text, eol, bom, expected.as_deref())
}

#[tauri::command(async)]
pub fn open_link(url: String) -> Result<(), AppError> {
    let url = check_link(&url)?;

    Ok(tauri_plugin_opener::open_url(url, None::<&str>)?)
}

#[tauri::command(async)]
pub fn reveal(access: State<'_, Mutex<Access>>, path: String) -> Result<(), AppError> {
    let path = access.lock()?.check(Path::new(&path))?;

    Ok(tauri_plugin_opener::reveal_item_in_dir(path)?)
}

#[tauri::command(async)]
pub fn list_folder(access: State<'_, Mutex<Access>>, path: String) -> Result<Vec<Entry>, AppError> {
    let path = access.lock()?.check(Path::new(&path))?;

    folder::list(&path)
}

#[tauri::command(async)]
pub fn load_settings(dirs: State<'_, Dirs>) -> Settings {
    settings::load(&dirs.settings)
}

#[tauri::command(async)]
pub fn save_settings(
    access: State<'_, Mutex<Access>>,
    dirs: State<'_, Dirs>,
    settings: Settings,
) -> Result<(), AppError> {
    // held until the file is in place, two replaces of one file disturb each other
    let access = access.lock()?;

    settings::store(&dirs.settings, &settings.checked(&access))
}

#[tauri::command(async)]
pub fn window_box(window: WebviewWindow) -> Result<WindowBox, AppError> {
    placement::read(&window)
}

#[tauri::command(async)]
pub fn recovery_write(
    access: State<'_, Mutex<Access>>,
    dirs: State<'_, Dirs>,
    doc: RecoveryDoc,
) -> Result<(), AppError> {
    // held for the same reason as in save_settings
    let access = access.lock()?;

    recovery::write(&dirs.recovery, &doc.checked(&access))
}

#[tauri::command(async)]
pub fn recovery_list(dirs: State<'_, Dirs>) -> Vec<RecoveryDoc> {
    recovery::list_all(&dirs.recovery)
}

#[tauri::command(async)]
pub fn recovery_remove(dirs: State<'_, Dirs>, id: String) -> Result<(), AppError> {
    recovery::remove(&dirs.recovery, &id)
}

#[tauri::command(async)]
pub fn take_launch_paths(launched: State<'_, LaunchPaths>) -> Result<Vec<String>, AppError> {
    launched.take()
}

#[tauri::command(async)]
pub fn render_export(
    text: String,
    title: String,
    options: ExportOptions,
) -> Result<String, AppError> {
    export::render(&text, &title, &options)
}

#[tauri::command]
pub async fn export_file(
    app: AppHandle,
    access: State<'_, Mutex<Access>>,
    text: String,
    title: String,
    options: ExportOptions,
    path: String,
) -> Result<(), AppError> {
    let path = access.lock()?.check(Path::new(&path))?;
    let html = export::render(&text, &title, &options)?;

    match options {
        ExportOptions::Pdf(pdf) => export::write_pdf(&app, html, &pdf, &path).await,
        ExportOptions::Html(_) => files::save(&path, &html, Eol::Lf, false, None).map(drop),
    }
}
