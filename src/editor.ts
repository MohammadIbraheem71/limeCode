import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { oneDark } from "@codemirror/theme-one-dark";

export interface Tab {
  path: string;
  name: string;
  state: EditorState;
  extensions: Extension[];
  dirty: boolean;
  modifiedMs: number;
  external: boolean;
  scrollTop: number;
}

export interface EditorCallbacks {
  onDirtyChange(path: string, dirty: boolean): void;
  onCursor(line: number, col: number): void;
  onActiveChange(tab: Tab | null): void;
}

/**
 * Owns a single CodeMirror EditorView and swaps EditorState per tab.
 * One view keeps the DOM small; per-tab state preserves undo history.
 */
export class EditorManager {
  readonly view: EditorView;
  private tabs = new Map<string, Tab>();
  private order: string[] = [];
  private activePath: string | null = null;
  private callbacks: EditorCallbacks;

  constructor(parent: HTMLElement, callbacks: EditorCallbacks) {
    this.callbacks = callbacks;
    this.view = new EditorView({
      parent,
      state: EditorState.create({ doc: "", extensions: this.extensions() }),
    });
  }

  private extensions(): Extension[] {
    return [
      basicSetup,
      oneDark,
      EditorView.updateListener.of((update) => this.handleUpdate(update)),
    ];
  }

  private handleUpdate(update: ViewUpdate) {
    const path = this.activePath;
    if (!path) return;
    const tab = this.tabs.get(path);
    if (!tab) return;

    tab.state = update.state;

    if (update.docChanged && !tab.dirty) {
      tab.dirty = true;
      this.callbacks.onDirtyChange(path, true);
    }
    if (update.selectionSet || update.docChanged) {
      const head = update.state.selection.main.head;
      const line = update.state.doc.lineAt(head);
      this.callbacks.onCursor(line.number, head - line.from + 1);
    }
  }

  get active(): Tab | null {
    return this.activePath ? (this.tabs.get(this.activePath) ?? null) : null;
  }

  list(): Tab[] {
    return this.order.map((p) => this.tabs.get(p)!).filter(Boolean);
  }

  has(path: string): boolean {
    return this.tabs.has(path);
  }

  activate(path: string) {
    const tab = this.tabs.get(path);
    if (!tab) return;

    if (this.activePath && this.activePath !== path) {
      const previous = this.tabs.get(this.activePath);
      if (previous) {
        previous.state = this.view.state;
        previous.scrollTop = this.view.scrollDOM.scrollTop;
      }
    }

    this.activePath = path;
    this.view.setState(tab.state);
    this.view.scrollDOM.scrollTop = tab.scrollTop;
    requestAnimationFrame(() => {
      this.view.scrollDOM.scrollTop = tab.scrollTop;
      this.view.focus();
    });

    const head = tab.state.selection.main.head;
    const line = tab.state.doc.lineAt(head);
    this.callbacks.onCursor(line.number, head - line.from + 1);
    this.callbacks.onActiveChange(tab);
  }

  openFile(path: string, name: string, content: string, modifiedMs: number) {
    if (this.tabs.has(path)) {
      this.activate(path);
      return;
    }
    const extensions = this.extensions();
    const tab: Tab = {
      path,
      name,
      state: EditorState.create({ doc: content, extensions }),
      extensions,
      dirty: false,
      modifiedMs,
      external: false,
      scrollTop: 0,
    };
    this.tabs.set(path, tab);
    this.order.push(path);
    this.activate(path);
  }

  getContent(path: string): string {
    return this.tabs.get(path)?.state.doc.toString() ?? "";
  }

  markSaved(path: string, modifiedMs: number) {
    const tab = this.tabs.get(path);
    if (!tab) return;
    tab.dirty = false;
    tab.external = false;
    tab.modifiedMs = modifiedMs;
    this.callbacks.onDirtyChange(path, false);
  }

  rename(oldPath: string, newPath: string, newName: string) {
    const tab = this.tabs.get(oldPath);
    if (!tab || oldPath === newPath) return;
    const index = this.order.indexOf(oldPath);
    this.tabs.delete(oldPath);
    tab.path = newPath;
    tab.name = newName;
    this.tabs.set(newPath, tab);
    if (index >= 0) this.order[index] = newPath;
    if (this.activePath === oldPath) this.activePath = newPath;
  }

  /** Replace a clean tab's contents (external change on disk). */
  setContent(path: string, content: string, modifiedMs: number) {
    const tab = this.tabs.get(path);
    if (!tab) return;
    const state = EditorState.create({ doc: content, extensions: tab.extensions });
    tab.state = state;
    tab.dirty = false;
    tab.external = false;
    tab.modifiedMs = modifiedMs;
    if (this.activePath === path) {
      this.view.setState(state);
      this.view.scrollDOM.scrollTop = tab.scrollTop;
    }
    this.callbacks.onDirtyChange(path, false);
  }

  setExternal(path: string, external: boolean) {
    const tab = this.tabs.get(path);
    if (!tab || tab.external === external) return;
    tab.external = external;
    this.callbacks.onDirtyChange(path, tab.dirty);
  }

  close(path: string) {
    const index = this.order.indexOf(path);
    if (index === -1) return;
    const wasActive = this.activePath === path;
    this.tabs.delete(path);
    this.order.splice(index, 1);

    if (!wasActive) return;

    this.activePath = null;
    const next = this.order[index] ?? this.order[index - 1] ?? null;
    if (next) {
      this.activate(next);
    } else {
      this.view.setState(EditorState.create({ doc: "", extensions: this.extensions() }));
      this.callbacks.onActiveChange(null);
    }
  }

  cycle(direction: 1 | -1) {
    if (this.order.length < 2 || !this.activePath) return;
    // order.length >= 2 guarantees the active path is present.
    const index = this.order.indexOf(this.activePath);
    const next = (index + direction + this.order.length) % this.order.length;
    this.activate(this.order[next]!);
  }

  focus() {
    this.view.focus();
  }
}
