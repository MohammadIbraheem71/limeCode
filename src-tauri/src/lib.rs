mod fs;
mod lsp;
mod settings;
mod watcher;

use lsp::LspManager;
use std::sync::Mutex;
use watcher::WatcherState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(WatcherState(Mutex::new(None)))
        .manage(LspManager::new())
        .invoke_handler(tauri::generate_handler![
            fs::list_dir,
            fs::index_workspace,
            fs::read_file,
            fs::write_file,
            fs::stat_path,
            fs::startup_target,
            lsp::lsp_open,
            lsp::lsp_change,
            lsp::lsp_close,
            lsp::lsp_completion,
            lsp::lsp_hover,
            settings::load_settings,
            settings::save_settings,
            watcher::watch_workspace,
        ])
        .run(tauri::generate_context!())
        .expect("error while running limeCode");
}
