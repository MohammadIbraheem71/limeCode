// Maps a file path to a human-readable language name.
// M2 extends this with CodeMirror language extensions.

const LANGUAGES: Record<string, string> = {
  rs: "Rust",
  py: "Python",
  pyw: "Python",
  pyi: "Python",
  c: "C",
  h: "C",
  cc: "C++",
  cpp: "C++",
  cxx: "C++",
  hpp: "C++",
  hh: "C++",
  cs: "C#",
  ts: "TypeScript",
  tsx: "TypeScript React",
  js: "JavaScript",
  jsx: "JavaScript React",
  mjs: "JavaScript",
  cjs: "JavaScript",
  html: "HTML",
  htm: "HTML",
  css: "CSS",
  scss: "SCSS",
  less: "Less",
  json: "JSON",
  jsonc: "JSON",
  md: "Markdown",
  markdown: "Markdown",
  toml: "TOML",
  yaml: "YAML",
  yml: "YAML",
  sh: "Shell",
  bash: "Shell",
  zsh: "Shell",
  fish: "Shell",
  go: "Go",
  java: "Java",
  kt: "Kotlin",
  php: "PHP",
  rb: "Ruby",
  swift: "Swift",
  sql: "SQL",
  xml: "XML",
  svg: "XML",
  lua: "Lua",
  r: "R",
  dart: "Dart",
  hs: "Haskell",
  ex: "Elixir",
  exs: "Elixir",
  tex: "LaTeX",
  ini: "INI",
  conf: "Config",
  makefile: "Makefile",
  cmake: "CMake",
  dockerfile: "Dockerfile",
  txt: "Plain Text",
};

export function extensionOf(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path;
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : name.toLowerCase();
}

export function languageName(path: string): string {
  return LANGUAGES[extensionOf(path)] ?? "Plain Text";
}

export function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}
