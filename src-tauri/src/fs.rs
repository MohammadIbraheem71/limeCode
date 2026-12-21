use std::path::Path;
use std::time::UNIX_EPOCH;

/// Names that are always skipped when listing a directory.
const SKIP_NAMES: [&str; 11] = [
    "node_modules",
    ".git",
    "target",
    "dist",
    ".next",
    ".venv",
    "__pycache__",
    ".cache",
    ".idea",
    ".DS_Store",
    ".docker-cargo",
];

fn should_skip(name: &str) -> bool {
    SKIP_NAMES.contains(&name)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FsEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileContents {
    pub content: String,
    pub modified_ms: u64,
}

pub fn modified_ms(meta: &std::fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[tauri::command]
pub async fn list_dir(path: String) -> Result<Vec<FsEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || list_dir_blocking(&path))
        .await
        .map_err(|e| e.to_string())?
}

fn list_dir_blocking(path: &str) -> Result<Vec<FsEntry>, String> {
    let mut builder = ignore::WalkBuilder::new(path);
    builder
        .max_depth(Some(1))
        .hidden(false)
        .parents(true)
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true)
        .require_git(false)
        .follow_links(false);

    let mut entries = Vec::new();
    for result in builder.build() {
        let dent = result.map_err(|e| e.to_string())?;
        if dent.depth() == 0 {
            continue;
        }
        let entry_path = dent.path();
        let name = entry_path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        if should_skip(&name) {
            continue;
        }
        let is_dir = dent.file_type().map(|t| t.is_dir()).unwrap_or(false);
        entries.push(FsEntry {
            name,
            path: entry_path.to_string_lossy().to_string(),
            is_dir,
        });
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

/// Full-file index used by the Ctrl+P palette. Capped so huge repositories
/// never make the index slower than a plain directory walk.
const MAX_INDEX_FILES: usize = 20_000;

#[tauri::command]
pub async fn index_workspace(path: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || index_workspace_blocking(&path))
        .await
        .map_err(|e| e.to_string())?
}

fn index_workspace_blocking(path: &str) -> Result<Vec<String>, String> {
    let root = Path::new(path);
    let mut builder = ignore::WalkBuilder::new(root);
    builder
        .hidden(true)
        .parents(true)
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true)
        .require_git(false)
        .follow_links(false);

    let mut files = Vec::new();
    for result in builder.build() {
        let entry = result.map_err(|e| e.to_string())?;
        if !entry
            .file_type()
            .map(|kind| kind.is_file())
            .unwrap_or(false)
        {
            continue;
        }
        let name = entry.file_name().to_string_lossy();
        if should_skip(&name) {
            continue;
        }
        let relative = entry.path().strip_prefix(root).unwrap_or(entry.path());
        files.push(relative.to_string_lossy().replace('\\', "/"));
        if files.len() >= MAX_INDEX_FILES {
            break;
        }
    }
    Ok(files)
}

#[tauri::command]
pub async fn read_file(path: String) -> Result<FileContents, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let meta = std::fs::metadata(&path).map_err(|e| format!("{path}: {e}"))?;
        let bytes = std::fs::read(&path).map_err(|e| format!("{path}: {e}"))?;
        if bytes.contains(&0) {
            return Err(format!("{path}: binary file"));
        }
        let content = String::from_utf8(bytes).map_err(|_| format!("{path}: not valid UTF-8"))?;
        Ok(FileContents {
            content,
            modified_ms: modified_ms(&meta),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn write_file(path: String, content: String) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let target = Path::new(&path);
        if let Some(parent) = target.parent()
            && !parent.as_os_str().is_empty()
            && !parent.exists()
        {
            std::fs::create_dir_all(parent).map_err(|e| format!("{}: {e}", parent.display()))?;
        }
        std::fs::write(target, content.as_bytes()).map_err(|e| format!("{path}: {e}"))?;
        let meta = std::fs::metadata(target).map_err(|e| format!("{path}: {e}"))?;
        Ok(modified_ms(&meta))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Returns the file's modified time in ms, or `None` if it does not exist.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupTarget {
    pub path: String,
    pub is_dir: bool,
}

/// An optional folder/file passed on the command line (`limecode <path>`).
#[tauri::command]
pub fn startup_target() -> Option<StartupTarget> {
    let arg = std::env::args().nth(1)?;
    let resolved = std::fs::canonicalize(&arg).ok()?;
    Some(StartupTarget {
        is_dir: resolved.is_dir(),
        path: resolved.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub async fn stat_path(path: String) -> Result<Option<u64>, String> {
    tauri::async_runtime::spawn_blocking(move || match std::fs::metadata(&path) {
        Ok(meta) => Ok(Some(modified_ms(&meta))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{path}: {e}")),
    })
    .await
    .map_err(|e| e.to_string())?
}
