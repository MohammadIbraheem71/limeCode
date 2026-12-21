# limeCode

[![Release build](https://github.com/MohammadIbraheem71/limeCode/actions/workflows/release.yml/badge.svg)](https://github.com/MohammadIbraheem71/limeCode/actions/workflows/release.yml)

A small, responsive Linux desktop IDE built with **Tauri 2**, **Vite**, **TypeScript** and **CodeMirror 6**. It keeps the UI dependency-free, lazy-loads language packs, and still works when language servers are unavailable.

> v1 focuses on editing and navigation: file tree, tabs, save, syntax highlighting, completions, diagnostics, fuzzy open and a command palette. An integrated terminal, git diff and debugger are intentionally out of scope for now.

---

## Contents

- [Quick start](#quick-start)
- [Install](#install)
- [Opening a workspace](#opening-a-workspace)
- [Language support](#language-support)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Settings](#settings)
- [Build from source](#build-from-source)
- [Docker workflow](#docker-workflow)
- [Repository layout](#repository-layout)
- [Performance](#performance)
- [Releases](#releases)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)

---

## Quick start

If the release bundles have already been built, run the AppImage from the repository root:

```bash
chmod +x src-tauri/target/release/bundle/appimage/limeCode_0.1.0_amd64.AppImage

./src-tauri/target/release/bundle/appimage/limeCode_0.1.0_amd64.AppImage \
  /path/to/project-or-file
```

On systems without FUSE:

```bash
tmp=$(mktemp -d)
cd "$tmp"

/path/to/limeCode_0.1.0_amd64.AppImage \
  --appimage-extract-and-run /path/to/project-or-file
```

Then press `Ctrl+P` to jump to any file in the workspace.

---

## Install

### From the `.deb` package

```bash
sudo apt install ./src-tauri/target/release/bundle/deb/limeCode_0.1.0_amd64.deb
limeCode /path/to/project-or-file
```

The package declares its WebKitGTK/GTK runtime dependencies, so `apt` will install anything missing.

### From the AppImage

No installation is required. Keep the `.AppImage` anywhere and run it directly, or use `--appimage-extract-and-run` as shown above. It needs WebKitGTK 4.1 and GTK 3 runtime libraries on the host.

---

## Opening a workspace

```bash
limeCode /path/to/folder    # open a folder as the workspace
limeCode /path/to/main.rs   # open a file; its parent folder becomes the workspace
limeCode                    # start empty, then use Ctrl+O
```

The file tree hides `.git`, `node_modules`, `target`, `dist` and other build caches, and respects `.gitignore`. The quick-open index (`Ctrl+P`) is built in the background from the same rule set.

When a file changes on disk, limeCode reloads clean tabs automatically. Dirty tabs are left alone.

---

## Language support

### First-class languages

| Language | Highlighting | LSP server discovered from `PATH` |
|---|---|---|
| Rust | Built-in | `rust-analyzer` |
| C / C++ | Built-in | `clangd` |
| Python | Built-in | `pyright-langserver` or `pylsp` |
| HTML / CSS / JSON | Built-in | optional `vscode-*-language-server` |
| TypeScript / JavaScript | Built-in | optional `typescript-language-server` |
| Markdown | Built-in | fallback completion |

### Also highlighted

Shell, YAML, TOML, Go, Java, Kotlin, C#, Dart, Ruby, Lua, SQL, Swift, Dockerfile, R, Haskell and PowerShell, plus aliases such as `.bash`, `.yml`, `.hpp`, `.jsx` and `.tsx`.

Every language always gets document-word and snippet completion. If an LSP server is missing, the status bar shows `LSP: offline` and editing continues normally.

To enable LSP features:

```bash
rustup component add rust-analyzer
sudo apt install clangd
npm install -g pyright typescript-language-server vscode-langservers-extracted
# optional Python alternative:
python3 -m pip install python-lsp-server
```

Restart limeCode after installing a server so it can be discovered from `PATH`.

---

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
| `Esc` | Close palette / search |

On macOS, use `Cmd` in place of `Ctrl`.

---

## Settings

Press `Ctrl+,` to change theme, font size, tab size, word wrap and autocomplete. Settings persist in the Tauri app config directory, typically:

```text
~/.config/com.limecode.app/settings.json
```

You can edit that file directly while limeCode is closed.

---

## Build from source

Requirements on the host:

- Linux with WebKitGTK 4.1 development libraries
- Node 22+
- Rust stable via [rustup](https://rustup.rs) (`rust-toolchain.toml` pins stable plus rustfmt/clippy)

Ubuntu 24.04 dependencies:

```bash
sudo apt install build-essential pkg-config curl git file \
  libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev librsvg2-dev \
  libayatana-appindicator3-dev libxdo-dev libssl-dev
```

Then:

```bash
npm ci
npm run tauri dev     # development window
npm run tauri build   # release bundles
```

Bundles are written to:

```text
src-tauri/target/release/bundle/deb/limeCode_0.1.0_amd64.deb
src-tauri/target/release/bundle/appimage/limeCode_0.1.0_amd64.AppImage
```

---

## Docker workflow

If you do not want to install GTK/WebKit dev packages on the host, use the pinned containers:

```bash
docker build -f docker/dev.Dockerfile -t limecode-dev .

./scripts/check.sh          # cargo check
./scripts/build.sh          # release .deb + .AppImage
./scripts/smoke.sh          # headless GUI E2E (builds limecode-test)
./scripts/verify-bundle.sh  # extract and launch the AppImage headlessly
./scripts/perf.sh           # startup / memory / large-file timings
```

The smoke test uses a mock `rust-analyzer` and OCR/pixel assertions to verify completion, hover, diagnostics, save, external-change reload, fuzzy open, commands, find/replace, theme toggle and status-bar content.

---

## Repository layout

```text
src-tauri/       Rust backend: fs commands, watcher, settings, JSON-RPC LSP client
src/             Vanilla TS frontend: CodeMirror tabs, lazy languages, palettes
scripts/         Build, smoke, bundle verification and perf harnesses
docker/          Pinned Ubuntu 24.04 dev/test images
.github/         Release workflow for v* tags
plan.md          Milestone plan, commit log and measured results
```

The Rust LSP client speaks JSON-RPC over stdio with `Content-Length` framing and partial-read buffering. The frontend uses one `EditorView` and swaps per-tab `EditorState`s, preserving undo history and scroll position.

---

## Performance

Targets: cold start < 400 ms · idle RAM < 120 MB · 10 MB file open < 1 s · keystroke < 16 ms.

Measured in the headless Ubuntu 24.04 container (Xvfb + software rendering, OCR-based readiness):

| Metric | Measured | Target |
|---|---:|---:|
| Cold start to window | 341 ms | < 400 ms ✅ |
| 10 MB file tab rendered | 2.6 s | < 1 s ❌ |
| Idle RSS / PSS | 398 MB / 240 MB | < 120 MB ❌ |

Cold start meets the target. Memory and large-file opening remain above target under software rendering; see `plan.md` for details. Run `./scripts/perf.sh` to reproduce on your machine.

The frontend build is split into a 452 KB main chunk (146 KB gzip) plus per-language chunks that load only when a matching file is opened.

---

## Releases

Push a `v*` tag to trigger `.github/workflows/release.yml`:

```bash
git tag v0.1.0
git push origin v0.1.0
```

The workflow builds inside Ubuntu 24.04, uploads both bundles as workflow artifacts and attaches them to the GitHub release.

---

## Troubleshooting

**AppImage will not start**
- Try `--appimage-extract-and-run` from a writable temporary directory.
- Install WebKitGTK 4.1 / GTK 3 runtime libraries.
- Check `ldd` output if a shared library is missing.

**Status shows `LSP: offline`**
- Install the relevant server and confirm it is on `PATH`.
- Restart limeCode after installation.
- Offline word/snippet completion still works; file opening is never blocked.

**Build fails with missing `webkit2gtk-4.1`**
- Install the host dependencies above, or use `./scripts/build.sh` with the Docker dev image.

**Headless/VM window is blank**
- limeCode needs an X11 or Wayland session. The test scripts provide Xvfb + OpenBox automatically.

**Settings seem stuck**
- Remove `~/.config/com.limecode.app/settings.json` to reset defaults.

---

## Contributing

Before opening a pull request:

```bash
npm run typecheck
./scripts/check.sh
docker run --rm -v "$PWD":/app -w /app limecode-dev \
  bash -lc 'cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings'
./scripts/smoke.sh
```

Keep changes small, preserve the vanilla-TS frontend and avoid pulling in a UI framework. Update `plan.md` when a milestone changes.
