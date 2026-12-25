mod access;
mod commands;
mod error;
pub mod export;
mod files;
mod folder;
mod launch;
mod placement;
mod recovery;
mod settings;

use std::env;
use std::path::Path;
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use tauri::{App, AppHandle, Emitter, Manager, WebviewWindow};

use access::Access;
use commands::Dirs;
use launch::LaunchPaths;
use recovery::RecoveryDoc;
use settings::Settings;

// the page shows the window when it is ready, a page that never gets there must not hide it
const SHOW_AFTER: Duration = Duration::from_secs(5);

pub fn run() -> tauri::Result<()> {
    let app = tauri::Builder::default()
        // the first plugin, so a second start ends before it touches anything
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            open_again(app, &args, Path::new(&cwd));
        }))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::pick_file,
            commands::pick_folder,
            commands::pick_save_path,
            commands::read_file,
            commands::file_version,
            commands::save_file,
            commands::open_link,
            commands::reveal,
            commands::list_folder,
            commands::load_settings,
            commands::save_settings,
            commands::window_box,
            commands::recovery_write,
            commands::recovery_list,
            commands::recovery_remove,
            commands::render_export,
            commands::export_file,
            commands::take_launch_paths,
        ])
        .setup(|app| {
            prepare_window(app);
            Ok(())
        })
        .build(tauri::generate_context!())?;

    let dirs = Dirs {
        settings: app.path().app_config_dir()?,
        recovery: app.path().app_local_data_dir()?.join("recovery"),
    };
    let access = Mutex::new(stored_access(
        &settings::load(&dirs.settings),
        &recovery::list_all(&dirs.recovery),
    ));
    let launched = LaunchPaths::default();
    let args: Vec<_> = env::args_os()
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect();

    // the window comes up without the files rather than not at all
    let _ = launched.add(&args, &env::current_dir().unwrap_or_default(), &access);

    app.manage(access);
    app.manage(launched);
    app.manage(dirs);

    // the window opens in run, so its commands always find the stored paths allowed
    app.run(|_, _| {});

    Ok(())
}

fn open_again(app: &AppHandle, args: &[String], cwd: &Path) {
    let access = app.state::<Mutex<Access>>();

    // the window comes forward even when the files cannot be opened
    let _ = app.state::<LaunchPaths>().add(args, cwd, &access);
    // without the paths, the page takes them when it is ready
    let _ = app.emit("open-paths", ());

    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn prepare_window(app: &App) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let stored = settings::load(&app.state::<Dirs>().settings).window;

    // the window is usable in any place, so an error only costs the old one
    let _ = placement::restore(&window, stored.as_ref());

    thread::spawn(move || {
        thread::sleep(SHOW_AFTER);
        show_if_hidden(&window);
    });
}

fn show_if_hidden(window: &WebviewWindow) {
    if window.is_visible().is_ok_and(|is_visible| !is_visible) {
        let _ = window.show();
    }
}

fn stored_access(settings: &Settings, copies: &[RecoveryDoc]) -> Access {
    let mut access = Access::default();
    let copied = copies.iter().filter_map(|copy| copy.path.as_ref());

    // a path that is gone must not stop the start or block the other paths
    for file in copied.chain(&settings.last_file) {
        let _ = access.allow_file(Path::new(file));
    }
    if let Some(folder) = &settings.last_folder {
        let _ = access.allow_folder(Path::new(folder));
    }

    access
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;

    use tempfile::TempDir;

    use super::*;
    use files::Eol;

    fn tree() -> (TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        for name in ["klasor", "baska"] {
            fs::create_dir(root.join(name)).unwrap();
            fs::write(root.join(name).join("a.md"), "a").unwrap();
            fs::write(root.join(name).join("b.md"), "b").unwrap();
        }

        (dir, root)
    }

    fn settings(folder: PathBuf, file: PathBuf) -> Settings {
        Settings {
            last_folder: Some(folder.display().to_string()),
            last_file: Some(file.display().to_string()),
            ..Settings::default()
        }
    }

    fn copy(path: Option<PathBuf>) -> RecoveryDoc {
        RecoveryDoc {
            id: "a".to_owned(),
            path: path.map(|p| p.display().to_string()),
            name: "a.md".to_owned(),
            text: "a".to_owned(),
            eol: Eol::Lf,
            bom: false,
            version: None,
        }
    }

    #[test]
    fn stored_paths_are_allowed_at_start() {
        let (_d, root) = tree();
        let access = stored_access(
            &settings(root.join("klasor"), root.join("baska\\a.md")),
            &[copy(None), copy(Some(root.join("yeni.md")))],
        );
        for allowed in ["klasor\\a.md", "klasor\\b.md", "baska\\a.md", "yeni.md"] {
            assert!(access.check(&root.join(allowed)).is_ok());
        }
        for blocked in ["baska\\b.md", "baska", "baska2.md"] {
            assert!(access.check(&root.join(blocked)).is_err());
        }

        let empty = stored_access(&Settings::default(), &[]);
        assert!(empty.check(&root.join("klasor\\a.md")).is_err());
    }

    #[test]
    fn missing_paths_do_not_block_the_others() {
        let (_d, root) = tree();
        let gone = root.join("yok\\alt");
        let missing = root.join("baska\\silinen.md");
        let access = stored_access(
            &settings(gone.clone(), PathBuf::from("bozuk\0ad.md")),
            &[
                copy(Some(PathBuf::new())),
                copy(Some(gone.join("a.md"))),
                copy(Some(missing.clone())),
                copy(Some(root.join("klasor\\b.md"))),
            ],
        );
        assert!(access.check(&root.join("klasor\\b.md")).is_ok());

        let path = access.check(&missing).unwrap();
        files::save(&path, "geri", Eol::Lf, false, None).unwrap();
        assert_eq!(fs::read(&missing).unwrap(), b"geri");

        let access = stored_access(&settings(root.join("klasor"), gone), &[]);
        assert!(access.check(&root.join("klasor\\a.md")).is_ok());
    }
}
