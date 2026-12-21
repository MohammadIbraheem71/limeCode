import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { search } from "@codemirror/search";
import { basicSetup } from "codemirror";
import { oneDark } from "@codemirror/theme-one-dark";

import { intelligenceExtension } from "./completion";
import { extensionOf } from "./lang";
import { languageExtension } from "./languages";
import { isLspSupported, type LspBridge, type LspDiagnostic } from "./lsp";
import type { Settings } from "./settings";

export interface Tab {
  path: string;
  name: string;
  state: EditorState;
  languageExt: Extension;
  dirty: boolean;
  modifiedMs: number;
  external: boolean;
  scrollTop: number;
}

export interface EditorCallbacks {
  onDirtyChange(path: string, dirty: boolean): void;
  onCursor(line: number, col: number): void;
  onActiveChange(tab: Tab | null): void;
  onDocChange(path: string, content: string): void;
}

function themeExtension(settings: Settings): Extension {
  return settings.theme === "light" ? [] : oneDark;
}

/**
 * Owns a single CodeMirror EditorView and swaps EditorState per tab.
 * Global settings live in Compartments so they can be reconfigured on every
 * tab (including inactive ones) without rebuilding documents.
 */
export class EditorManager {
  readonly view: EditorView;
  private tabs = new Map<string, Tab>();
  private order: string[] = [];
  private activePath: string | null = null;
  private callbacks: EditorCallbacks;
  private settings: Settings;

  private themeCompartment = new Compartment();
  private wrapCompartment = new Compartment();
  private tabSizeCompartment = new Compartment();
  private languageCompartment = new Compartment();
  private intelligenceCompartment = new Compartment();
  private diagnostics = new Map<string, LspDiagnostic[]>();
  private bridge: LspBridge;

  constructor(
    parent: HTMLElement,
    callbacks: EditorCallbacks,
    settings: Settings,
    bridge: LspBridge,
  ) {
    this.callbacks = callbacks;
    this.settings = settings;
    this.bridge = bridge;
    this.view = new EditorView({ parent, state: this.makeState("") });
  }

  private makeState(
    doc: string,
    languageExt: Extension = [],
    path: string | null = null,
  ): EditorState {
    return EditorState.create({
      doc,
      extensions: [
        basicSetup,
        search({ top: true }),
        this.themeCompartment.of(themeExtension(this.settings)),
        this.wrapCompartment.of(
          this.settings.wordWrap ? EditorView.lineWrapping : [],
        ),
        this.tabSizeCompartment.of(EditorState.tabSize.of(this.settings.tabSize)),
        this.languageCompartment.of(languageExt),
        this.intelligenceCompartment.of(this.intelligenceFor(path)),
        EditorView.updateListener.of((update) => this.handleUpdate(update)),
      ],
    });
  }

  private intelligenceFor(path: string | null): Extension {
    return intelligenceExtension(
      path,
      path ? extensionOf(path) : "",
      this.bridge,
      this.settings.autocomplete,
    );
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
    if (update.docChanged && isLspSupported(path) && update.state.doc.length < 2_000_000) {
      this.callbacks.onDocChange(path, update.state.doc.toString());
    }
    if (update.selectionSet || update.docChanged) {
      const head = update.state.selection.main.head;
      const line = update.state.doc.lineAt(head);
      this.callbacks.onCursor(line.number, head - line.from + 1);
    }
  }

  /** Reconfigure theme / wrap / tab size / intelligence on every open tab. */
  applySettings(settings: Settings) {
    this.settings = settings;
    const baseEffects = [
      this.themeCompartment.reconfigure(themeExtension(settings)),
      this.wrapCompartment.reconfigure(
        settings.wordWrap ? EditorView.lineWrapping : [],
      ),
      this.tabSizeCompartment.reconfigure(EditorState.tabSize.of(settings.tabSize)),
    ];
    for (const tab of this.tabs.values()) {
      const effects = [
        ...baseEffects,
        this.intelligenceCompartment.reconfigure(this.intelligenceFor(tab.path)),
      ];
      tab.state = tab.state.update({ effects }).state;
    }
    if (this.activePath) {
      const active = this.tabs.get(this.activePath);
      if (active) this.view.setState(active.state);
    }
  }

  async loadLanguage(path: string) {
    const ext = await languageExtension(path);
    const tab = this.tabs.get(path);
    if (!tab) return;
    tab.languageExt = ext;
    tab.state = tab.state.update({
      effects: this.languageCompartment.reconfigure(ext),
    }).state;
    if (this.activePath === path) this.view.setState(tab.state);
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
    const tab: Tab = {
      path,
      name,
      state: this.makeState(content, [], path),
      languageExt: [],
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
    let state = this.makeState(content, tab.languageExt, path);
    const stored = this.diagnostics.get(path);
    if (stored?.length) {
      state = state.update(
        setDiagnostics(state, this.toDiagnostics(state, stored)),
      ).state;
    }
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

  private toDiagnostics(state: EditorState, items: LspDiagnostic[]): Diagnostic[] {
    const doc = state.doc;
    const result: Diagnostic[] = [];
    for (const item of items) {
      const startLine = doc.line(
        Math.min(doc.lines, Math.max(1, item.range.start.line + 1)),
      );
      const endLine = doc.line(
        Math.min(doc.lines, Math.max(1, item.range.end.line + 1)),
      );
      const from = Math.min(
        startLine.to,
        startLine.from + Math.max(0, item.range.start.character),
      );
      const to = Math.min(
        endLine.to,
        endLine.from + Math.max(0, item.range.end.character),
      );
      if (to < from) continue;
      const severity =
        item.severity === 1
          ? "error"
          : item.severity === 2
            ? "warning"
            : item.severity === 4
              ? "hint"
              : "info";
      result.push({
        from,
        to,
        severity,
        message: item.message,
        source: item.source,
      });
    }
    return result;
  }

  /** Apply diagnostics published by a language server for one path. */
  applyDiagnostics(path: string, items: LspDiagnostic[]) {
    this.diagnostics.set(path, items);
    const tab = this.tabs.get(path);
    if (!tab) return;
    const spec = setDiagnostics(tab.state, this.toDiagnostics(tab.state, items));
    if (this.activePath === path) {
      this.view.dispatch(spec);
    } else {
      tab.state = tab.state.update(spec).state;
    }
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
    this.diagnostics.delete(path);
    this.order.splice(index, 1);

    if (!wasActive) return;

    this.activePath = null;
    const next = this.order[index] ?? this.order[index - 1] ?? null;
    if (next) {
      this.activate(next);
    } else {
      this.view.setState(this.makeState(""));
      this.callbacks.onActiveChange(null);
    }
  }

  cycle(direction: 1 | -1) {
    if (this.order.length < 2 || !this.activePath) return;
    const index = this.order.indexOf(this.activePath);
    const next = (index + direction + this.order.length) % this.order.length;
    this.activate(this.order[next]!);
  }

  focus() {
    this.view.focus();
  }
}
