import "./styles.css";

import { confirm, open, save } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { openSearchPanel } from "@codemirror/search";

import { EditorManager, type Tab } from "./editor";
import { FileIndex } from "./fileindex";
import { readFile, startupTarget, statPath, watchWorkspace, writeFile } from "./fs";
import { basename, languageName } from "./lang";
import { LspBridge, lspLanguageId, type LspStatus } from "./lsp";
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  type Settings,
} from "./settings";
import type { FsChange } from "./types";
import { FileTree } from "./ui/filetree";
import { Palette, type PaletteItem } from "./ui/palette";
import { initSettingsUI } from "./ui/settings";
import { renderTabbar } from "./ui/tabbar";
import { toast } from "./ui/toast";

const sidebar = document.getElementById("sidebar")!;
const sidebarResizer = document.getElementById("sidebar-resizer")!;
const workspaceNameEl = document.getElementById("workspace-name")!;
const treeEl = document.getElementById("file-tree")!;
const tabbarEl = document.getElementById("tabbar")!;
const editorEl = document.getElementById("editor")!;
const emptyState = document.getElementById("empty-state")!;
const statusLeft = document.getElementById("status-left")!;
const statusLang = document.getElementById("status-lang")!;
const statusPos = document.getElementById("status-pos")!;
const statusLsp = document.getElementById("status-lsp")!;
const openFolderBtn = document.getElementById("open-folder")!;

let rootName = "limeCode";
let workspaceRoot: string | null = null;
let settings: Settings = { ...DEFAULT_SETTINGS };
let settingsTimer: number | undefined;

const lsp = new LspBridge();
const lspStatus = new Map<string, LspStatus>();

lsp.onStatus = (status) => {
  lspStatus.set(status.language, status);
  updateLspStatus();
};
lsp.onDiagnostics = (path, diagnostics) => {
  editor.applyDiagnostics(path, diagnostics);
};

const tree = new FileTree(treeEl, (path) => void openPath(path));
const fileIndex = new FileIndex();

const editor = new EditorManager(editorEl, {
  onDirtyChange() {
    renderTabs();
  },
  onCursor(line, col) {
    statusPos.textContent = `Ln ${line}, Col ${col}`;
  },
  onActiveChange(tab) {
    renderTabs();
    updateActiveChrome(tab);
  },
  onDocChange(path, content) {
    lsp.change(path, content);
  },
}, settings, lsp);

const palette = new Palette(() => editor.focus());

function applySettings(next: Settings, persist = true) {
  settings = next;
  document.body.dataset.theme = next.theme;
  document.documentElement.style.setProperty(
    "--editor-font-size",
    `${next.fontSize}px`,
  );
  editor.applySettings(next);
  if (persist) {
    window.clearTimeout(settingsTimer);
    settingsTimer = window.setTimeout(() => void saveSettings(next), 250);
  }
}

const settingsUi = initSettingsUI(settings, (next) => applySettings(next));

function renderTabs() {
  renderTabbar(
    tabbarEl,
    editor.list(),
    editor.active?.path ?? null,
    (path) => editor.activate(path),
    (path) => void closeTab(path),
  );
  const active = editor.active;
  emptyState.classList.toggle("hidden", active !== null);
  document.title = active
    ? `${active.name}${active.dirty ? " •" : ""} — limeCode`
    : "limeCode";
}

function updateActiveChrome(tab: Tab | null) {
  statusLang.textContent = tab ? languageName(tab.path) : "Plain Text";
  tree.setActive(tab?.path ?? null);
  updateLspStatus();
}

function updateLspStatus() {
  const tab = editor.active;
  const languageId = tab ? lspLanguageId(tab.path) : null;
  if (!tab || !languageId) {
    statusLsp.classList.add("hidden");
    return;
  }

  statusLsp.classList.remove("hidden");
  const reason = lsp.offlineReason(tab.path);
  if (reason) {
    statusLsp.textContent = "LSP: offline";
    statusLsp.dataset.state = "offline";
    statusLsp.title = reason;
    return;
  }

  const status = lspStatus.get(languageId);
  if (status?.state === "ready") {
    statusLsp.textContent = "LSP: ready";
    statusLsp.dataset.state = "ready";
    statusLsp.title = `${languageId} (${status.detail})`;
  } else if (status?.state === "error" || status?.state === "missing") {
    statusLsp.textContent = "LSP: offline";
    statusLsp.dataset.state = "offline";
    statusLsp.title = status.detail;
  } else {
    statusLsp.textContent = "LSP: starting…";
    statusLsp.dataset.state = "starting";
    statusLsp.title = `${languageId} is starting`;
  }
}

function documentRoot(path: string): string {
  return workspaceRoot ?? parentDir(path);
}

async function openPath(path: string) {
  if (editor.has(path)) {
    editor.activate(path);
    return;
  }
  try {
    const file = await readFile(path);
    editor.openFile(path, basename(path), file.content, file.modifiedMs);
    void editor.loadLanguage(path);
    void lsp.open(path, documentRoot(path), file.content);
  } catch (error) {
    toast(String(error));
  }
}

async function setWorkspace(folder: string) {
  workspaceRoot = folder;
  fileIndex.setRoot(folder);
  rootName = basename(folder) || folder;
  workspaceNameEl.textContent = rootName;
  statusLeft.textContent = rootName;

  try {
    await watchWorkspace(folder);
  } catch (error) {
    toast(`Watch failed: ${error}`);
  }
  await tree.setRoot(folder);
}

async function openFolder() {
  const folder = await open({ directory: true, multiple: false, title: "Open Folder" });
  if (typeof folder !== "string") return;
  await setWorkspace(folder);
}

function parentDir(path: string): string {
  const index = path.lastIndexOf("/");
  return index > 0 ? path.slice(0, index) : "/";
}

function goToFile(): void {
  const items: PaletteItem[] = fileIndex.all.map((relative) => ({
    label: relative,
    detail: relative.includes("/") ? relative.slice(0, relative.lastIndexOf("/")) : undefined,
    run: () => void openPath(fileIndex.resolve(relative)),
  }));
  palette.open(items, "Go to file…");
}

function showCommands(): void {
  const items: PaletteItem[] = [
    { label: "Go to File", detail: "Ctrl+P", run: goToFile },
    { label: "Open Folder", detail: "Ctrl+O", run: () => void openFolder() },
    { label: "Save", detail: "Ctrl+S", run: () => void saveActive() },
    { label: "Save As", detail: "Ctrl+Shift+S", run: () => void saveActive(true) },
    { label: "Close Tab", detail: "Ctrl+W", run: () => {
      const active = editor.active;
      if (active) void closeTab(active.path);
    } },
    { label: "Find", detail: "Ctrl+F", run: () => openSearchPanel(editor.view) },
    { label: "Toggle Sidebar", detail: "Ctrl+B", run: toggleSidebar },
    { label: "Toggle Theme", run: () => applySettings({
      ...settings,
      theme: settings.theme === "dark" ? "light" : "dark",
    }) },
    { label: "Settings", detail: "Ctrl+,", run: () => settingsUi.open() },
  ];
  palette.open(items, "Type a command…");
}

async function boot() {
  settings = await loadSettings();
  applySettings(settings, false);
  settingsUi.setValues(settings);

  try {
    const target = await startupTarget();
    if (!target) return;
    if (target.isDir) {
      await setWorkspace(target.path);
    } else {
      await setWorkspace(parentDir(target.path));
      await openPath(target.path);
    }
  } catch (error) {
    toast(String(error));
  }
}

async function saveActive(saveAs = false) {
  const tab = editor.active;
  if (!tab) return;

  let path = tab.path;
  if (saveAs) {
    const chosen = await save({ title: "Save As", defaultPath: tab.path });
    if (!chosen) return;
    path = chosen;
  }

  const content = editor.getContent(tab.path);
  try {
    const modifiedMs = await writeFile(path, content);
    if (path !== tab.path) {
      lsp.close(tab.path);
      editor.rename(tab.path, path, basename(path));
      tree.setActive(path);
      void editor.loadLanguage(path);
      void lsp.open(path, documentRoot(path), content);
    }
    editor.markSaved(path, modifiedMs);
    toast(`Saved ${basename(path)}`);
    if (saveAs) void tree.refresh();
  } catch (error) {
    toast(String(error));
  }
}

async function closeTab(path: string) {
  const tab = editor.list().find((t) => t.path === path);
  if (!tab) return;
  if (tab.dirty) {
    const discard = await confirm(`Discard unsaved changes to ${tab.name}?`, {
      title: "Unsaved Changes",
      kind: "warning",
      okLabel: "Discard",
      cancelLabel: "Keep",
    });
    if (!discard) return;
  }
  lsp.close(path);
  editor.close(path);
}

// ---- File watching -------------------------------------------------------

const pending = new Set<string>();
let refreshTimer: number | undefined;

function scheduleRefresh(change: FsChange) {
  for (const path of change.paths) pending.add(path);
  window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => void applyChanges(), 250);
}

async function applyChanges() {
  const changed = [...pending];
  pending.clear();
  await tree.refresh();
  fileIndex.scheduleRebuild();

  for (const tab of editor.list()) {
    if (!changed.includes(tab.path)) continue;
    const modifiedMs = await statPath(tab.path);
    if (modifiedMs === null || modifiedMs === tab.modifiedMs) continue;

    if (tab.dirty) {
      editor.setExternal(tab.path, true);
    } else {
      try {
        const file = await readFile(tab.path);
        editor.setContent(tab.path, file.content, file.modifiedMs);
        lsp.change(tab.path, file.content);
      } catch {
        // File may have been deleted mid-flight; leave the buffer as-is.
      }
    }
  }
}

void listen<FsChange>("fs-change", (event) => scheduleRefresh(event.payload));

// ---- Chrome / layout -----------------------------------------------------

openFolderBtn.addEventListener("click", () => void openFolder());

let dragStartX = 0;
let dragStartWidth = 0;
sidebarResizer.addEventListener("pointerdown", (event) => {
  dragStartX = event.clientX;
  dragStartWidth = sidebar.getBoundingClientRect().width;
  sidebarResizer.setPointerCapture(event.pointerId);
  document.body.classList.add("resizing");
});
sidebarResizer.addEventListener("pointermove", (event) => {
  if (!sidebarResizer.hasPointerCapture(event.pointerId)) return;
  const width = Math.min(480, Math.max(180, dragStartWidth + event.clientX - dragStartX));
  sidebar.style.width = `${width}px`;
});
sidebarResizer.addEventListener("pointerup", (event) => {
  sidebarResizer.releasePointerCapture(event.pointerId);
  document.body.classList.remove("resizing");
});

function toggleSidebar() {
  sidebar.classList.toggle("collapsed");
  sidebarResizer.classList.toggle("hidden");
}

// ---- Keybindings ---------------------------------------------------------

window.addEventListener("keydown", (event) => {
  if (palette.isOpen || event.defaultPrevented) return;

  if (event.key === "Tab" && (event.ctrlKey || event.metaKey) && !event.altKey) {
    event.preventDefault();
    editor.cycle(event.shiftKey ? -1 : 1);
    return;
  }

  const mod = event.ctrlKey || event.metaKey;
  if (!mod) return;

  switch (event.key.toLowerCase()) {
    case "s":
      event.preventDefault();
      void saveActive(event.shiftKey);
      break;
    case "o":
      event.preventDefault();
      void openFolder();
      break;
    case "p":
      event.preventDefault();
      if (event.shiftKey) showCommands();
      else goToFile();
      break;
    case "f":
      event.preventDefault();
      openSearchPanel(editor.view);
      break;
    case "w": {
      event.preventDefault();
      const active = editor.active;
      if (active) void closeTab(active.path);
      break;
    }
    case "b":
      event.preventDefault();
      toggleSidebar();
      break;
    case ",":
      event.preventDefault();
      settingsUi.open();
      break;
  }
});

renderTabs();
editor.focus();
void boot();
