import { listDir } from "../fs";
import type { FsEntry } from "../types";

/** Lazy, gitignore-aware directory tree. Children load only when expanded. */
export class FileTree {
  private container: HTMLElement;
  private onOpen: (path: string) => void;
  private expanded = new Set<string>();
  private children = new Map<string, FsEntry[]>();
  private root: string | null = null;
  private activePath: string | null = null;

  constructor(container: HTMLElement, onOpen: (path: string) => void) {
    this.container = container;
    this.onOpen = onOpen;
  }

  async setRoot(path: string) {
    this.root = path;
    this.expanded.clear();
    this.children.clear();
    await this.load(path);
    this.render();
  }

  clear() {
    this.root = null;
    this.expanded.clear();
    this.children.clear();
    this.activePath = null;
    this.render();
  }

  setActive(path: string | null) {
    if (this.activePath === path) return;
    this.activePath = path;
    this.render();
  }

  private async load(dir: string) {
    this.children.set(dir, await listDir(dir));
  }

  /** Reload the root and every expanded directory (after fs notifications). */
  async refresh() {
    if (!this.root) return;
    const dirs = [this.root, ...this.expanded];
    for (const dir of dirs) {
      try {
        await this.load(dir);
      } catch {
        this.expanded.delete(dir);
        this.children.delete(dir);
      }
    }
    this.render();
  }

  private async toggle(dir: string) {
    if (this.expanded.has(dir)) {
      this.expanded.delete(dir);
    } else {
      this.expanded.add(dir);
      if (!this.children.has(dir)) {
        try {
          await this.load(dir);
        } catch {
          this.expanded.delete(dir);
        }
      }
    }
    this.render();
  }

  render() {
    this.container.replaceChildren();
    if (!this.root) {
      const empty = document.createElement("div");
      empty.className = "tree-empty";
      empty.textContent = "No folder open";
      this.container.append(empty);
      return;
    }
    const frag = document.createDocumentFragment();
    this.renderDir(this.root, 0, frag);
    this.container.append(frag);
  }

  private renderDir(dir: string, depth: number, frag: DocumentFragment) {
    const entries = this.children.get(dir);
    if (!entries) return;

    for (const entry of entries) {
      const row = document.createElement("div");
      row.className = "tree-row";
      row.style.paddingLeft = `${8 + depth * 12}px`;
      row.dataset.path = entry.path;

      if (entry.isDir) row.classList.add("is-dir");
      if (entry.path === this.activePath) row.classList.add("active");

      const chevron = document.createElement("span");
      chevron.className = "chevron";
      chevron.textContent = entry.isDir ? (this.expanded.has(entry.path) ? "▾" : "▸") : "";

      const name = document.createElement("span");
      name.className = "entry-name";
      name.textContent = entry.name;

      row.append(chevron, name);
      row.addEventListener("click", () => {
        if (entry.isDir) void this.toggle(entry.path);
        else this.onOpen(entry.path);
      });

      frag.append(row);

      if (entry.isDir && this.expanded.has(entry.path)) {
        this.renderDir(entry.path, depth + 1, frag);
      }
    }
  }
}
