# limeCode — Build Plan

A blazing-fast, lightweight desktop IDE: Tauri 2 (Rust) + Vite + TypeScript + CodeMirror 6.

**Rule:** every milestone below is completed, then committed and pushed to `origin/main` before the next begins. Check the box and record the commit hash. Each milestone is tagged `m0`, `m1`, … and tags are pushed with the branch.

---

## Stack Decisions (locked)

| Layer | Choice |
|---|---|
| Shell | Tauri 2 |
| UI | Vanilla TypeScript + Vite (no framework) |
| Editor | CodeMirror 6 (`@codemirror/*`) |
| LSP | Custom JSON-RPC client in Rust (tokio stdio) |
| Settings | JSON in Tauri app config dir |
| Packaging | `.deb` + `.AppImage` (build on oldest supported base in CI) |

**Languages (first class):** Rust (`rust-analyzer`), C/C++ (`clangd`), Python (`pyright-langserver` / `pylsp`), HTML/CSS/Markdown/JSON (fallback + optional langservers). All other languages: highlighting via `@codemirror/legacy-modes` + word/snippet completion.

**Performance targets:** cold start < 400 ms · idle RAM < 120 MB · 10 MB file open < 1 s · keystroke < 16 ms.

**Out of scope for v1:** integrated terminal, git status/diff, debugger (fast-follow).

---

## M0 — Toolchain & Scaffold

- [x] Install Rust via `rustup` (user-local, no root) with `rust-toolchain.toml` pinning stable + fmt/clippy.
- [x] Ensure Tauri Linux dev deps (webkit2gtk-4.1, gtk3, libsoup3, librsvg2, appindicator).
- [x] Scaffold Tauri 2 + Vite `vanilla-ts`.
- [x] Mount CodeMirror 6 in the window; app opens and renders an editable buffer.
- [x] `npm run build` (frontend) and `cargo check` (backend) pass.
- [x] Commit + push **M0**.

## M1 — Workspace Core

- [x] Rust commands: `read_dir` (lazy, `.gitignore`-aware via `ignore`), `read_file`, `write_file`.
- [x] Open-folder flow + lazy file tree sidebar.
- [x] Tabs: open, switch, close, dirty tracking, save / save-as.
- [x] Preserve scroll + undo per tab (swap `EditorState`, one `EditorView`).
- [x] `notify` file watcher → refresh tree, flag externally-modified files.
- [x] Commit + push **M1**.

## M2 — Editor & Themes

- [x] Extension → language detection; lazy dynamic import of language packs.
- [x] Highlighting: Rust, Python, C/C++, HTML, CSS, Markdown, JSON + long-tail legacy modes.
- [x] Theme system (dark + light), font size, tab size, word wrap.
- [x] Settings persistence in app config dir.
- [x] Default keymap (save, tab cycling, palette hooks).
- [x] Commit + push **M2**.

## M3 — Language Intelligence (LSP + Fallback)

- [x] Rust `LspManager`: spawn, initialize, `didOpen`/`didChange`, JSON-RPC `Content-Length` framing with partial-read buffering.
- [x] Server discovery from `PATH`: `rust-analyzer`, `clangd`, `pyright-langserver`/`pylsp`, optional web servers.
- [x] Completion, hover, `publishDiagnostics` → CM6 completions/lint.
- [x] Always-on fallback: document-word (`completeAnyWord`) + snippet completions merged with LSP.
- [x] Status-bar indicator when a language has no server; graceful degradation.
- [x] Commit + push **M3**.

## M4 — Navigation

- [x] Background, gitignore-aware file index (cached, debounced).
- [x] Ctrl+P fuzzy open with subsequence scoring + match highlight.
- [x] Ctrl+Shift+P command palette (open folder, save, save-as, close tab, toggle theme, find).
- [x] Status bar: language, LSP state, cursor position, encoding.
- [x] Ctrl+F find / replace (CM6 search).
- [x] Commit + push **M4**.

## M5 — Packaging, Release & Performance

- [x] `tauri build` → `.deb` + `.AppImage`; verify AppImage launches (or extracts with `--appimage-extract-and-run`).
- [x] Bundle splitting + lazy loading; measure startup, RAM, 10 MB file open against targets.
- [x] `rust-toolchain.toml`, `.gitignore`, README (build + run + system deps).
- [x] GitHub Actions release workflow: build on pinned older Ubuntu container, upload artifacts on tag.
- [x] Final commit + push **M5**.

---

## Commit Log

| Milestone | Commit | Date |
|---|---|---|
| plan | `ee6e79c` | 2026-12-14 |
| M0 | `fb9a84f` (tag `m0`) | 2026-12-14 |
| M1 | `4a5c778` (tag `m1`) | 2026-12-14 |
| M2 | `16a52d3` (tag `m2`) | 2026-12-14 |
| M3 | `b02d4c1` (tag `m3`) | 2026-12-21 |
| M4 | `4d946f2` (tag `m4`) | 2026-12-21 |
| M5 | `816d299` (tag `m5`) | 2026-12-21 |

## Notes / Environment

- Ubuntu 26.04, Node 22, 20 cores. GitHub remote over SSH (verified).
- `sudo` requires an interactive password in the agent context → system dev packages must be installed by the user once.
- `./scripts/smoke.sh` runs a headless E2E in `limecode-test`: mock `rust-analyzer` verifies completion, hover, diagnostics, save, and file watching; a second run without a server verifies the offline fallback; a final workspace run checks fuzzy open, commands, theme toggle, find, and status-bar encoding.
- Release bundles: `limeCode_0.1.0_amd64.deb` (2.99 MiB) and `limeCode_0.1.0_amd64.AppImage` (77.98 MiB), built on Ubuntu 24.04. `./scripts/verify-bundle.sh` extracts the AppImage and opens a file in a headless window.
- Frontend split: 452 KB main chunk (146 KB gzip); language packs are lazy chunks loaded on demand.
- Headless performance (`./scripts/perf.sh`, Xvfb + software rendering, OCR-based readiness): cold window 341 ms; small-file tab 2.5 s; idle RSS 398 MB / PSS 240 MB; 10 MB tab 2.6 s, RSS 488 MB / PSS 332 MB. The cold-start target is met; RAM and large-file targets are missed in this software-rendered container and are documented as follow-up work.
