mod access;
mod commands;
mod error;
mod files;

use std::sync::Mutex;

use access::Access;

pub fn run() -> tauri::Result<()> {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Mutex::new(Access::default()))
        .invoke_handler(tauri::generate_handler![
            commands::pick_file,
            commands::pick_folder,
            commands::pick_save_path,
            commands::read_file,
            commands::file_version,
            commands::save_file,
            commands::open_link,
            commands::reveal,
        ])
        .run(tauri::generate_context!())
}
