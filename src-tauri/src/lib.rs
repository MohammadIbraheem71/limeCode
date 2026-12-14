mod fs;
mod settings;
mod watcher;

use std::sync::Mutex;
use watcher::WatcherState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(WatcherState(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            fs::list_dir,
            fs::read_file,
            fs::write_file,
            fs::stat_path,
            fs::startup_target,
            settings::load_settings,
            settings::save_settings,
            watcher::watch_workspace,
        ])
        .run(tauri::generate_context!())
        .expect("error while running limeCode");
}
