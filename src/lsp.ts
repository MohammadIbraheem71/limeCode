import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { extensionOf } from "./lang";

export interface LspCompletionItem {
  label: string;
  kind?: number;
  detail?: string;
  documentation?: string;
  insertText?: string;
  insertTextFormat?: number;
  sortText?: string;
}

export interface LspRange {
  start: { line: number; character: number };
  end: { line: number; character: number };
}

export interface LspDiagnostic {
  range: LspRange;
  severity?: number;
  message: string;
  source?: string;
}

export interface LspStatus {
  language: string;
  state: "starting" | "ready" | "missing" | "error" | string;
  detail: string;
}

/** Extensions that map to a language server language id. */
const LANGUAGE_IDS: Record<string, string> = {
  rs: "rust",
  py: "python",
  pyw: "python",
  pyi: "python",
  c: "c",
  h: "c",
  cc: "cpp",
  cpp: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  hh: "cpp",
  ts: "typescript",
  tsx: "typescriptreact",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascriptreact",
  html: "html",
  htm: "html",
  css: "css",
  scss: "css",
  less: "css",
  json: "json",
  jsonc: "json",
};

export function lspLanguageId(path: string): string | null {
  return LANGUAGE_IDS[extensionOf(path)] ?? null;
}

export function isLspSupported(path: string): boolean {
  return lspLanguageId(path) !== null;
}

interface DocEntry {
  languageId: string;
  /** Latest text known to the editor, used to replay changes after startup. */
  text: string;
  ready: boolean;
}

/**
 * Thin bridge to the Rust LSP manager. Keeps track of which buffers are open,
 * debounces didChange notifications, and never throws at call sites: a missing
 * or broken language server simply degrades to the offline completion source.
 */
export class LspBridge {
  private docs = new Map<string, DocEntry>();
  private changeTimers = new Map<string, number>();
  private unavailable = new Map<string, string>();

  onStatus: ((status: LspStatus) => void) | null = null;
  onDiagnostics: ((path: string, diagnostics: LspDiagnostic[]) => void) | null =
    null;

  constructor() {
    void listen<LspStatus>("lsp-status", (event) => {
      const status = event.payload;
      if (status.state === "missing" || status.state === "error") {
        this.unavailable.set(status.language, status.detail);
      } else if (status.state === "ready") {
        this.unavailable.delete(status.language);
      }
      this.onStatus?.(status);
    });

    void listen<{ path: string; diagnostics: LspDiagnostic[] }>(
      "lsp-diagnostics",
      (event) => {
        this.onDiagnostics?.(event.payload.path, event.payload.diagnostics ?? []);
      },
    );
  }

  /** Whether we already know that no usable server exists for this buffer. */
  offlineReason(path: string): string | null {
    const languageId = lspLanguageId(path);
    if (!languageId) return "no language server for this file type";
    return this.unavailable.get(languageId) ?? null;
  }

  async open(path: string, root: string, text: string): Promise<void> {
    const languageId = lspLanguageId(path);
    if (!languageId || this.docs.has(path)) return;

    const entry: DocEntry = { languageId, text, ready: false };
    this.docs.set(path, entry);

    if (this.unavailable.has(languageId)) return;

    try {
      await invoke("lsp_open", { path, languageId, root, text });
      // The buffer may have changed while the server was initializing.
      const current = this.docs.get(path);
      if (!current) {
        void invoke("lsp_close", { path, languageId }).catch(() => {});
        return;
      }
      current.ready = true;
      if (current.text !== text) {
        void this.sendChange(path, current);
      }
    } catch {
      // `lsp-status` reports the reason; keep the buffer on the fallback path.
      this.unavailable.set(languageId, "unavailable");
    }
  }

  change(path: string, text: string): void {
    const entry = this.docs.get(path);
    if (!entry) return;
    entry.text = text;
    if (!entry.ready) return;

    window.clearTimeout(this.changeTimers.get(path));
    const timer = window.setTimeout(() => {
      this.changeTimers.delete(path);
      const current = this.docs.get(path);
      if (current?.ready) void this.sendChange(path, current);
    }, 150);
    this.changeTimers.set(path, timer);
  }

  private async sendChange(path: string, entry: DocEntry): Promise<void> {
    try {
      await invoke("lsp_change", {
        path,
        languageId: entry.languageId,
        text: entry.text,
      });
    } catch {
      entry.ready = false;
    }
  }

  close(path: string): void {
    const entry = this.docs.get(path);
    if (!entry) return;
    this.docs.delete(path);
    window.clearTimeout(this.changeTimers.get(path));
    this.changeTimers.delete(path);
    if (!entry.ready) return;
    void invoke("lsp_close", { path, languageId: entry.languageId }).catch(
      () => {},
    );
  }

  async completion(
    path: string,
    line: number,
    character: number,
  ): Promise<LspCompletionItem[]> {
    const entry = this.docs.get(path);
    if (!entry?.ready) return [];
    try {
      return await invoke<LspCompletionItem[]>("lsp_completion", {
        path,
        languageId: entry.languageId,
        line,
        character,
      });
    } catch {
      return [];
    }
  }

  async hover(
    path: string,
    line: number,
    character: number,
  ): Promise<string | null> {
    const entry = this.docs.get(path);
    if (!entry?.ready) return null;
    try {
      return await invoke<string | null>("lsp_hover", {
        path,
        languageId: entry.languageId,
        line,
        character,
      });
    } catch {
      return null;
    }
  }
}
