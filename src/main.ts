import "./styles.css";

import { confirm, open, save } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";

import { EditorManager, type Tab } from "./editor";
import { readFile, startupTarget, statPath, watchWorkspace, writeFile } from "./fs";
import { basename, languageName } from "./lang";
import type { FsChange } from "./types";
import { FileTree } from "./ui/filetree";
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
const openFolderBtn = document.getElementById("open-folder")!;

let rootName = "limeCode";

const tree = new FileTree(treeEl, (path) => void openPath(path));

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
});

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
}

async function openPath(path: string) {
  if (editor.has(path)) {
    editor.activate(path);
    return;
  }
  try {
    const file = await readFile(path);
    editor.openFile(path, basename(path), file.content, file.modifiedMs);
  } catch (error) {
    toast(String(error));
  }
}

async function setWorkspace(folder: string) {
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

async function boot() {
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
      editor.rename(tab.path, path, basename(path));
      tree.setActive(path);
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
  }
});

renderTabs();
editor.focus();
void boot();
