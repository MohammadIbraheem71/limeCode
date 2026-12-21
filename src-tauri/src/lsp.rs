use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicI64, AtomicU8, Ordering};
use std::time::Duration;

use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, State};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::{Mutex, oneshot};
use url::Url;

type Slot = Arc<Mutex<Option<Arc<Server>>>>;

pub struct LspManager(Mutex<HashMap<String, Slot>>);

impl LspManager {
    pub fn new() -> Self {
        Self(Mutex::new(HashMap::new()))
    }
}

struct DocState {
    version: i64,
    text: String,
}

struct Server {
    language: String,
    root: PathBuf,
    stdin: Mutex<ChildStdin>,
    child: Mutex<Child>,
    pending: Mutex<HashMap<i64, oneshot::Sender<Value>>>,
    next_id: AtomicI64,
    /// 1 = full sync, 2 = incremental (we send whole-document ranges).
    sync_kind: AtomicU8,
    docs: Mutex<HashMap<String, DocState>>,
}

impl Server {
    async fn send(&self, value: Value) -> Result<(), String> {
        let body = serde_json::to_vec(&value).map_err(|e| e.to_string())?;
        let mut stdin = self.stdin.lock().await;
        let header = format!("Content-Length: {}\r\n\r\n", body.len());
        stdin
            .write_all(header.as_bytes())
            .await
            .map_err(|e| e.to_string())?;
        stdin.write_all(&body).await.map_err(|e| e.to_string())?;
        stdin.flush().await.map_err(|e| e.to_string())
    }

    async fn notify(&self, method: &str, params: Value) -> Result<(), String> {
        self.send(json!({ "jsonrpc": "2.0", "method": method, "params": params }))
            .await
    }

    async fn request(
        &self,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<Value, String> {
        let id = self.next_id.fetch_add(1, Ordering::SeqCst);
        let (tx, rx) = oneshot::channel();
        self.pending.lock().await.insert(id, tx);
        self.send(json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }))
            .await?;

        match tokio::time::timeout(timeout, rx).await {
            Ok(Ok(value)) => {
                if let Some(error) = value.get("error") {
                    return Err(error.to_string());
                }
                Ok(value.get("result").cloned().unwrap_or(Value::Null))
            }
            Ok(Err(_)) => Err("language server closed the connection".into()),
            Err(_) => {
                self.pending.lock().await.remove(&id);
                Err("language server timed out".into())
            }
        }
    }
}

fn emit_status(app: &AppHandle, language: &str, state: &str, detail: &str) {
    let _ = app.emit(
        "lsp-status",
        json!({ "language": language, "state": state, "detail": detail }),
    );
}

fn is_executable(path: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        path.is_file()
            && path
                .metadata()
                .map(|m| m.permissions().mode() & 0o111 != 0)
                .unwrap_or(false)
    }
    #[cfg(not(unix))]
    {
        path.is_file()
    }
}

fn which(cmd: &str) -> bool {
    std::env::var_os("PATH")
        .map(|paths| std::env::split_paths(&paths).any(|dir| is_executable(&dir.join(cmd))))
        .unwrap_or(false)
}

fn find_server(language: &str) -> Option<(String, Vec<String>)> {
    let candidates: Vec<(&str, Vec<&str>)> = match language {
        "rust" => vec![("rust-analyzer", vec![])],
        "python" => vec![("pyright-langserver", vec!["--stdio"]), ("pylsp", vec![])],
        "c" | "cpp" => vec![("clangd", vec![])],
        "html" => vec![("vscode-html-language-server", vec!["--stdio"])],
        "css" => vec![("vscode-css-language-server", vec!["--stdio"])],
        "json" => vec![("vscode-json-language-server", vec!["--stdio"])],
        "typescript" | "javascript" => vec![("typescript-language-server", vec!["--stdio"])],
        _ => vec![],
    };
    for (cmd, args) in candidates {
        if which(cmd) {
            return Some((
                cmd.to_string(),
                args.into_iter().map(str::to_string).collect(),
            ));
        }
    }
    None
}

fn path_to_uri(path: &str) -> String {
    Url::from_file_path(path)
        .map(|url| url.to_string())
        .unwrap_or_else(|_| format!("file://{path}"))
}

fn uri_to_path(uri: &str) -> String {
    Url::parse(uri)
        .ok()
        .and_then(|url| url.to_file_path().ok())
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| uri.to_string())
}

fn end_position(text: &str) -> (u32, u32) {
    let mut line = 0u32;
    let mut last_start = 0usize;
    for (index, byte) in text.bytes().enumerate() {
        if byte == b'\n' {
            line += 1;
            last_start = index + 1;
        }
    }
    // LSP columns are UTF-16 code units, not bytes.
    let character = text[last_start..].encode_utf16().count() as u32;
    (line, character)
}

fn extract_sync(result: &Value) -> u8 {
    match result.pointer("/capabilities/textDocumentSync") {
        Some(Value::Number(n)) => n.as_u64().unwrap_or(1) as u8,
        Some(Value::Object(obj)) => obj.get("change").and_then(|c| c.as_u64()).unwrap_or(1) as u8,
        _ => 1,
    }
}

async fn read_loop(server: Arc<Server>, stdout: ChildStdout, app: AppHandle) {
    let mut reader = BufReader::new(stdout);
    loop {
        let message = match read_message(&mut reader).await {
            Ok(Some(value)) => value,
            _ => break,
        };

        if let Some(id) = message.get("id").and_then(|v| v.as_i64()) {
            if let Some(tx) = server.pending.lock().await.remove(&id) {
                let _ = tx.send(message);
            }
            continue;
        }

        if message.get("method").and_then(|v| v.as_str()) == Some("textDocument/publishDiagnostics")
            && let Some(params) = message.get("params")
        {
            let uri = params
                .get("uri")
                .and_then(|v| v.as_str())
                .unwrap_or_default();
            let diagnostics = params
                .get("diagnostics")
                .cloned()
                .unwrap_or_else(|| Value::Array(Vec::new()));
            let payload = json!({
                "path": uri_to_path(uri),
                "language": server.language,
                "diagnostics": diagnostics,
            });
            let _ = app.emit("lsp-diagnostics", payload);
        }
    }
}

async fn read_message<R: AsyncBufReadExt + Unpin>(
    reader: &mut R,
) -> std::io::Result<Option<Value>> {
    let mut content_length: Option<usize> = None;
    loop {
        let mut line = String::new();
        let read = reader.read_line(&mut line).await?;
        if read == 0 {
            return Ok(None);
        }
        let trimmed = line.trim_end();
        if trimmed.is_empty() {
            break;
        }
        if let Some(rest) = trimmed.strip_prefix("Content-Length:") {
            content_length = rest.trim().parse().ok();
        }
    }

    let length = content_length
        .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::InvalidData, "missing length"))?;
    let mut buffer = vec![0u8; length];
    reader.read_exact(&mut buffer).await?;
    Ok(Some(serde_json::from_slice(&buffer)?))
}

async fn spawn_server(app: &AppHandle, language: &str, root: &str) -> Result<Arc<Server>, String> {
    let Some((program, args)) = find_server(language) else {
        emit_status(app, language, "missing", "no language server installed");
        return Err(format!("no language server installed for {language}"));
    };

    let mut command = Command::new(&program);
    command
        .args(&args)
        .current_dir(root)
        .kill_on_drop(true)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null());

    let mut child = command.spawn().map_err(|e| {
        emit_status(app, language, "error", &e.to_string());
        e.to_string()
    })?;

    let stdin = child.stdin.take().ok_or("server has no stdin")?;
    let stdout = child.stdout.take().ok_or("server has no stdout")?;

    let server = Arc::new(Server {
        language: language.to_string(),
        root: PathBuf::from(root),
        stdin: Mutex::new(stdin),
        child: Mutex::new(child),
        pending: Mutex::new(HashMap::new()),
        next_id: AtomicI64::new(1),
        sync_kind: AtomicU8::new(1),
        docs: Mutex::new(HashMap::new()),
    });

    let reader_server = server.clone();
    let reader_app = app.clone();
    tauri::async_runtime::spawn(async move {
        read_loop(reader_server, stdout, reader_app).await;
    });

    emit_status(app, language, "starting", &program);

    let root_uri = path_to_uri(root);
    let name = Path::new(root)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| root.to_string());
    let params = json!({
        "processId": std::process::id(),
        "clientInfo": { "name": "limeCode", "version": env!("CARGO_PKG_VERSION") },
        "rootUri": root_uri,
        "workspaceFolders": [{ "uri": root_uri, "name": name }],
        "capabilities": {
            "textDocument": {
                "synchronization": { "didSave": false, "dynamicRegistration": false },
                "completion": {
                    "contextSupport": true,
                    "completionItem": { "snippetSupport": true, "documentationFormat": ["markdown", "plaintext"] }
                },
                "hover": { "contentFormat": ["markdown", "plaintext"] },
                "publishDiagnostics": { "relatedInformation": false }
            },
            "workspace": { "workspaceFolders": true, "configuration": false }
        }
    });

    match server
        .request("initialize", params, Duration::from_secs(25))
        .await
    {
        Ok(result) => {
            server
                .sync_kind
                .store(extract_sync(&result), Ordering::SeqCst);
            let _ = server.notify("initialized", json!({})).await;
            emit_status(app, language, "ready", &program);
            Ok(server)
        }
        Err(error) => {
            emit_status(app, language, "error", &error);
            let mut child = server.child.lock().await;
            let _ = child.kill().await;
            Err(error)
        }
    }
}

async fn ensure_server(
    app: &AppHandle,
    state: &State<'_, LspManager>,
    language: &str,
    root: &str,
) -> Result<Arc<Server>, String> {
    let slot: Slot = {
        let mut map = state.0.lock().await;
        map.entry(language.to_string())
            .or_insert_with(|| Arc::new(Mutex::new(None)))
            .clone()
    };

    let mut guard = slot.lock().await;
    if let Some(server) = guard.clone() {
        if server.root.as_path() == Path::new(root) {
            return Ok(server);
        }
        let mut child = server.child.lock().await;
        let _ = child.kill().await;
        drop(child);
        *guard = None;
    }

    let server = spawn_server(app, language, root).await?;
    *guard = Some(server.clone());
    Ok(server)
}

async fn get_server(state: &State<'_, LspManager>, language: &str) -> Option<Arc<Server>> {
    let slot = { state.0.lock().await.get(language).cloned() }?;
    let guard = slot.lock().await;
    guard.clone()
}

#[tauri::command]
pub async fn lsp_open(
    app: AppHandle,
    state: State<'_, LspManager>,
    path: String,
    language_id: String,
    root: String,
    text: String,
) -> Result<(), String> {
    let server = ensure_server(&app, &state, &language_id, &root).await?;

    let version = 1;
    server.docs.lock().await.insert(
        path.clone(),
        DocState {
            version,
            text: text.clone(),
        },
    );

    server
        .notify(
            "textDocument/didOpen",
            json!({
                "textDocument": {
                    "uri": path_to_uri(&path),
                    "languageId": language_id,
                    "version": version,
                    "text": text
                }
            }),
        )
        .await
}

#[tauri::command]
pub async fn lsp_change(
    state: State<'_, LspManager>,
    path: String,
    language_id: String,
    text: String,
) -> Result<(), String> {
    let Some(server) = get_server(&state, &language_id).await else {
        return Ok(());
    };

    let mut docs = server.docs.lock().await;
    let Some(doc) = docs.get_mut(&path) else {
        return Ok(());
    };
    let previous = std::mem::replace(&mut doc.text, text.clone());
    doc.version += 1;
    let version = doc.version;
    drop(docs);

    let content_changes = if server.sync_kind.load(Ordering::SeqCst) == 2 {
        let (line, character) = end_position(&previous);
        json!([{
            "range": { "start": { "line": 0, "character": 0 }, "end": { "line": line, "character": character } },
            "text": text
        }])
    } else {
        json!([{ "text": text }])
    };

    server
        .notify(
            "textDocument/didChange",
            json!({
                "textDocument": { "uri": path_to_uri(&path), "version": version },
                "contentChanges": content_changes
            }),
        )
        .await
}

#[tauri::command]
pub async fn lsp_close(
    state: State<'_, LspManager>,
    path: String,
    language_id: String,
) -> Result<(), String> {
    let Some(server) = get_server(&state, &language_id).await else {
        return Ok(());
    };
    server.docs.lock().await.remove(&path);
    server
        .notify(
            "textDocument/didClose",
            json!({ "textDocument": { "uri": path_to_uri(&path) } }),
        )
        .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LspCompletionItem {
    label: String,
    kind: Option<u32>,
    detail: Option<String>,
    documentation: Option<String>,
    insert_text: Option<String>,
    insert_text_format: Option<u32>,
    sort_text: Option<String>,
}

fn markup_text(value: &Value) -> Option<String> {
    match value {
        Value::String(text) => Some(text.clone()),
        Value::Object(obj) => obj
            .get("value")
            .and_then(|v| v.as_str())
            .map(str::to_string),
        Value::Array(items) => {
            let parts: Vec<String> = items.iter().filter_map(markup_text).collect();
            if parts.is_empty() {
                None
            } else {
                Some(parts.join("\n\n"))
            }
        }
        _ => None,
    }
}

#[tauri::command]
pub async fn lsp_completion(
    state: State<'_, LspManager>,
    path: String,
    language_id: String,
    line: u32,
    character: u32,
) -> Result<Vec<LspCompletionItem>, String> {
    let Some(server) = get_server(&state, &language_id).await else {
        return Ok(Vec::new());
    };
    if !server.docs.lock().await.contains_key(&path) {
        return Ok(Vec::new());
    }

    let result = server
        .request(
            "textDocument/completion",
            json!({
                "textDocument": { "uri": path_to_uri(&path) },
                "position": { "line": line, "character": character }
            }),
            Duration::from_secs(8),
        )
        .await?;

    let items = match result {
        Value::Array(items) => items,
        Value::Object(obj) => obj
            .get("items")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default(),
        _ => Vec::new(),
    };

    Ok(items
        .into_iter()
        .filter_map(|item| {
            let label = item.get("label")?.as_str()?.to_string();
            Some(LspCompletionItem {
                label,
                kind: item.get("kind").and_then(|v| v.as_u64()).map(|v| v as u32),
                detail: item
                    .get("detail")
                    .and_then(|v| v.as_str())
                    .map(str::to_string),
                documentation: item.get("documentation").and_then(markup_text),
                insert_text: item
                    .get("insertText")
                    .and_then(|v| v.as_str())
                    .map(str::to_string),
                insert_text_format: item
                    .get("insertTextFormat")
                    .and_then(|v| v.as_u64())
                    .map(|v| v as u32),
                sort_text: item
                    .get("sortText")
                    .and_then(|v| v.as_str())
                    .map(str::to_string),
            })
        })
        .collect())
}

#[tauri::command]
pub async fn lsp_hover(
    state: State<'_, LspManager>,
    path: String,
    language_id: String,
    line: u32,
    character: u32,
) -> Result<Option<String>, String> {
    let Some(server) = get_server(&state, &language_id).await else {
        return Ok(None);
    };
    if !server.docs.lock().await.contains_key(&path) {
        return Ok(None);
    }

    let result = server
        .request(
            "textDocument/hover",
            json!({
                "textDocument": { "uri": path_to_uri(&path) },
                "position": { "line": line, "character": character }
            }),
            Duration::from_secs(5),
        )
        .await?;

    Ok(result.get("contents").and_then(markup_text))
}
