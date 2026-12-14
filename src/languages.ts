import { StreamLanguage } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { extensionOf } from "./lang";

// Dynamic imports so each language ships as its own chunk and loads on demand.
type Loader = () => Promise<Extension>;

const loaders: Record<string, Loader> = {
  rs: async () => (await import("@codemirror/lang-rust")).rust(),
  py: async () => (await import("@codemirror/lang-python")).python(),
  c: async () => (await import("@codemirror/lang-cpp")).cpp(),
  cpp: async () => (await import("@codemirror/lang-cpp")).cpp(),
  html: async () => (await import("@codemirror/lang-html")).html(),
  css: async () => (await import("@codemirror/lang-css")).css(),
  scss: async () => (await import("@codemirror/lang-css")).css(),
  less: async () => (await import("@codemirror/lang-css")).css(),
  json: async () => (await import("@codemirror/lang-json")).json(),
  md: async () => (await import("@codemirror/lang-markdown")).markdown(),
  xml: async () => (await import("@codemirror/lang-xml")).xml(),
  svg: async () => (await import("@codemirror/lang-xml")).xml(),
  js: async () => (await import("@codemirror/lang-javascript")).javascript(),
  jsx: async () =>
    (await import("@codemirror/lang-javascript")).javascript({ jsx: true }),
  ts: async () =>
    (await import("@codemirror/lang-javascript")).javascript({ typescript: true }),
  tsx: async () =>
    (await import("@codemirror/lang-javascript")).javascript({
      typescript: true,
      jsx: true,
    }),

  // Long-tail languages via CodeMirror's legacy stream modes.
  sh: async () =>
    StreamLanguage.define((await import("@codemirror/legacy-modes/mode/shell")).shell),
  yaml: async () =>
    StreamLanguage.define((await import("@codemirror/legacy-modes/mode/yaml")).yaml),
  toml: async () =>
    StreamLanguage.define((await import("@codemirror/legacy-modes/mode/toml")).toml),
  go: async () =>
    StreamLanguage.define((await import("@codemirror/legacy-modes/mode/go")).go),
  java: async () =>
    StreamLanguage.define((await import("@codemirror/legacy-modes/mode/clike")).java),
  kt: async () =>
    StreamLanguage.define((await import("@codemirror/legacy-modes/mode/clike")).kotlin),
  cs: async () =>
    StreamLanguage.define((await import("@codemirror/legacy-modes/mode/clike")).csharp),
  dart: async () =>
    StreamLanguage.define((await import("@codemirror/legacy-modes/mode/clike")).dart),
  rb: async () =>
    StreamLanguage.define((await import("@codemirror/legacy-modes/mode/ruby")).ruby),
  lua: async () =>
    StreamLanguage.define((await import("@codemirror/legacy-modes/mode/lua")).lua),
  sql: async () =>
    StreamLanguage.define(
      (await import("@codemirror/legacy-modes/mode/sql")).standardSQL,
    ),
  swift: async () =>
    StreamLanguage.define((await import("@codemirror/legacy-modes/mode/swift")).swift),
  dockerfile: async () =>
    StreamLanguage.define(
      (await import("@codemirror/legacy-modes/mode/dockerfile")).dockerFile,
    ),
  r: async () =>
    StreamLanguage.define((await import("@codemirror/legacy-modes/mode/r")).r),
  hs: async () =>
    StreamLanguage.define(
      (await import("@codemirror/legacy-modes/mode/haskell")).haskell,
    ),
  ps1: async () =>
    StreamLanguage.define(
      (await import("@codemirror/legacy-modes/mode/powershell")).powerShell,
    ),
};

const aliases: Record<string, string> = {
  h: "c",
  hh: "cpp",
  hpp: "cpp",
  cxx: "cpp",
  cc: "cpp",
  pyw: "py",
  pyi: "py",
  mjs: "js",
  cjs: "js",
  htm: "html",
  jsonc: "json",
  markdown: "md",
  yml: "yaml",
  kts: "kt",
  bash: "sh",
  zsh: "sh",
  fish: "sh",
};

const cache = new Map<string, Promise<Extension>>();

export function languageExtension(path: string): Promise<Extension> {
  const ext = extensionOf(path);
  const key = aliases[ext] ?? ext;
  const loader = loaders[key];
  if (!loader) return Promise.resolve([]);

  let pending = cache.get(key);
  if (!pending) {
    pending = loader().catch(() => []);
    cache.set(key, pending);
  }
  return pending;
}
