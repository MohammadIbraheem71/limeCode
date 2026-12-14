use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use std::path::{Component, Path};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};

const IGNORED_COMPONENTS: [&str; 9] = [
    "node_modules",
    ".git",
    "target",
    "dist",
    ".next",
    ".venv",
    "__pycache__",
    ".cache",
    ".docker-cargo",
];

#[derive(Default)]
pub struct WatcherState(pub Mutex<Option<RecommendedWatcher>>);

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FsChange {
    pub kind: String,
    pub paths: Vec<String>,
}

fn is_ignored(path: &Path) -> bool {
    path.components().any(|c| match c {
        Component::Normal(name) => name
            .to_str()
            .map(|s| IGNORED_COMPONENTS.contains(&s))
            .unwrap_or(false),
        _ => false,
    })
}

#[tauri::command]
pub fn watch_workspace(
    app: AppHandle,
    state: State<'_, WatcherState>,
    path: String,
) -> Result<(), String> {
    let mut guard = state
        .0
        .lock()
        .map_err(|_| "watcher lock poisoned".to_string())?;
    // Dropping the previous watcher stops it.
    *guard = None;

    let root = Path::new(&path).to_path_buf();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        let Ok(event) = res else { return };
        let paths: Vec<String> = event
            .paths
            .iter()
            .filter(|p| !is_ignored(p))
            .map(|p| p.to_string_lossy().to_string())
            .collect();
        if paths.is_empty() {
            return;
        }
        let _ = app.emit(
            "fs-change",
            FsChange {
                kind: format!("{:?}", event.kind),
                paths,
            },
        );
    })
    .map_err(|e| e.to_string())?;

    watcher
        .watch(&root, RecursiveMode::Recursive)
        .map_err(|e| format!("watch {}: {e}", root.display()))?;

    *guard = Some(watcher);
    Ok(())
}
