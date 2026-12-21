# limeCode

A blazing-fast, lightweight desktop IDE built with **Tauri 2**, **Vite**, **TypeScript** and **CodeMirror 6**. It stays small by keeping the UI dependency-free and loading language packs and the LSP client only when needed.

## Features

- Gitignore-aware file tree, tabs with independent undo/scroll, save / save-as and live reload on external edits.
- Syntax highlighting for Rust, C/C++, Python, HTML, CSS, Markdown, JSON, TypeScript/JavaScript and 40+ legacy languages via lazy-loaded packs.
- LSP-powered completion, hover and inline diagnostics for Rust (`rust-analyzer`), C/C++ (`clangd`), Python (`pyright-langserver` / `pylsp`) and web languages. Missing servers never block editing: document-word and snippet completion always work.
- `Ctrl+P` fuzzy file open with highlighted matches, `Ctrl+Shift+P` command palette, `Ctrl+F` find/replace.
- Dark/light themes and persistent settings (font size, tab size, word wrap, autocomplete).

## Requirements

Linux (tested on Ubuntu 24.04):

```bash
sudo apt install build-essential pkg-config curl git file \
  libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev librsvg2-dev \
  libayatana-appindicator3-dev libxdo-dev libssl-dev
```

Node 22+ and Rust stable (via [rustup](https://rustup.rs)) are also needed. The versions used by development are pinned in `rust-toolchain.toml`.

## Build and run

```bash
npm install
npm run tauri dev          # development window
npm run tauri build        # .deb + .AppImage in src-tauri/target/release/bundle/
```

Bundles are written to:

- `src-tauri/target/release/bundle/deb/limeCode_0.1.0_amd64.deb`
- `src-tauri/target/release/bundle/appimage/limeCode_0.1.0_amd64.AppImage`

Run an AppImage directly, or on systems without FUSE:

```bash
./limeCode_0.1.0_amd64.AppImage --appimage-extract-and-run
```

Install the `.deb` with `sudo dpkg -i limeCode_0.1.0_amd64.deb`.

### Docker workflow (no system packages on the host)

The repository includes pinned containers so builds and tests do not depend on the host's GTK/WebKit version:

```bash
docker build -f docker/dev.Dockerfile -t limecode-dev .
./scripts/check.sh         # cargo check
./scripts/build.sh         # release bundles
./scripts/smoke.sh         # headless GUI smoke test (needs limecode-test image, built by the script)
./scripts/perf.sh          # startup / memory / large-file timings
```

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+O` | Open folder |
| `Ctrl+P` | Go to file (fuzzy) |
| `Ctrl+Shift+P` | Command palette |
| `Ctrl+S` / `Ctrl+Shift+S` | Save / Save As |
| `Ctrl+W` | Close tab |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Cycle tabs |
| `Ctrl+F` | Find / replace |
| `Ctrl+B` | Toggle sidebar |
| `Ctrl+,` | Settings |
| `Ctrl+Space` | Force completion |

## Architecture

- `src-tauri/` — Rust backend: filesystem commands, file watcher, settings storage and a custom JSON-RPC LSP client (tokio stdio, `Content-Length` framing, graceful discovery from `PATH`).
- `src/` — vanilla TypeScript frontend: one CodeMirror `EditorView`, per-tab `EditorState`, lazy language packs, offline completions, quick-open index and palettes.
- `scripts/` — build, headless smoke test (mock LSP + OCR assertions) and performance measurement.

The frontend build is split into a small main chunk plus per-language chunks that are imported only when a matching file is opened.

## Performance

Targets: cold start < 400 ms · idle RAM < 120 MB · 10 MB file open < 1 s · keystroke < 16 ms.

Measured in the headless Ubuntu 24.04 container (Xvfb + software rendering, OCR-based readiness):

| Metric | Measured | Target |
|---|---:|---:|
| Cold start to window | 341 ms | < 400 ms |
| 10 MB file tab rendered | 2.6 s | < 1 s |
| Idle RSS / PSS | 398 MB / 240 MB | < 120 MB |

Cold start meets the target; memory and large-file opening remain above target under software rendering. Run `./scripts/perf.sh` to reproduce, and see `plan.md` for full details.

## Releases

Push a `v*` tag (for example `git tag v0.1.0 && git push origin v0.1.0`) to trigger `.github/workflows/release.yml`. It builds inside a pinned Ubuntu 24.04 container, uploads the `.deb` and `.AppImage` as workflow artifacts and attaches them to the GitHub release.
