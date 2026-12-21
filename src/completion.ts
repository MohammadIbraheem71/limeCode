import {
  autocompletion,
  completeAnyWord,
  completeFromList,
  snippetCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
} from "@codemirror/autocomplete";
import type { Extension } from "@codemirror/state";
import { hoverTooltip } from "@codemirror/view";

import type { LspBridge, LspCompletionItem } from "./lsp";

// ---------------------------------------------------------------------------
// Offline fallback: language keywords and snippets. These are always available
// so completion keeps working when no language server is installed.
// ---------------------------------------------------------------------------

function words(list: string): Completion[] {
  return list
    .split(/\s+/)
    .filter(Boolean)
    .map((label) => ({ label, type: "keyword" }));
}

const KEYWORDS: Record<string, Completion[]> = {
  rust: words(
    "fn let mut pub struct enum union impl trait match if else while for loop return use mod crate self super async await move ref where dyn type const static unsafe extern as in break continue",
  ),
  python: words(
    "def class import from as if elif else for while return yield try except finally with lambda pass raise global nonlocal assert async await in not and or is None True False",
  ),
  c: words(
    "int char float double void struct enum union typedef const static extern volatile unsigned signed long short bool if else for while do switch case break continue return sizeof goto include",
  ),
  cpp: words(
    "int char float double void auto bool struct class enum union typedef const constexpr static extern volatile unsigned signed long short if else for while do switch case break continue return namespace template typename public private protected virtual override final new delete this nullptr using include std string vector",
  ),
  javascript: words(
    "const let var function return if else for while do switch case break continue class extends new this import export from default async await try catch finally throw typeof instanceof delete void yield of in",
  ),
  typescript: words(
    "const let var function return if else for while do switch case break continue class extends new this import export from default async await try catch finally throw typeof instanceof interface type enum public private protected readonly static implements namespace declare keyof as satisfies",
  ),
  html: words(
    "div span section article header footer main nav aside button input textarea form label a p ul ol li table thead tbody tr td th img figure figcaption script link meta style canvas video audio select option",
  ),
  css: words(
    "display position color background margin padding border font flex grid width height top left right bottom z-index opacity transition transform gap align-items justify-content flex-direction overflow cursor box-shadow",
  ),
  json: words("true false null"),
  sh: words(
    "echo export cd if then else elif fi for while do done case esac function local return read set source",
  ),
  go: words(
    "package import func type struct interface map chan var const if else for range return go defer select switch case break continue",
  ),
  java: words(
    "class interface extends implements public private protected static final abstract void int long double float boolean char String if else for while do switch case return new import package try catch finally throw this super",
  ),
  kotlin: words(
    "fun val var class object interface data enum if else when for while do return package import private public protected internal override suspend companion init",
  ),
  csharp: words(
    "using namespace class struct interface record public private protected internal static readonly void int long string bool var if else for foreach while do switch case return new async await try catch finally throw this base",
  ),
  ruby: words(
    "def end class module if elsif else unless while until do return require require_relative attr_accessor attr_reader attr_writer nil true false self yield",
  ),
  lua: words(
    "function end local if then else elseif for while do return require nil true false and or not",
  ),
  sql: words(
    "SELECT FROM WHERE INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE INDEX VIEW JOIN LEFT RIGHT INNER OUTER ON GROUP BY ORDER LIMIT OFFSET HAVING DISTINCT AS AND OR NULL",
  ),
  swift: words(
    "func let var class struct enum protocol extension if else for while repeat return import guard defer switch case break continue async await throws try catch nil true false self",
  ),
  php: words(
    "function class interface trait public private protected static if else elseif foreach for while do return echo namespace use new try catch finally throw",
  ),
  dart: words(
    "class void var final const if else for while do return import extends implements with mixin async await try catch finally throw new this super",
  ),
  haskell: words(
    "let in where if then else case of data type newtype class instance import module do return deriving",
  ),
  r: words("function if else for while repeat return library require NULL TRUE FALSE"),
};

interface SnippetDef {
  label: string;
  detail: string;
  template: string;
}

const SNIPPETS: Record<string, SnippetDef[]> = {
  rust: [
    { label: "fn", detail: "function", template: "fn ${name}(${}) {\n\t${}\n}" },
    { label: "main", detail: "main function", template: "fn main() {\n\t${}\n}" },
    { label: "struct", detail: "struct", template: "struct ${Name} {\n\t${}\n}" },
    { label: "impl", detail: "impl block", template: "impl ${Name} {\n\t${}\n}" },
    { label: "match", detail: "match expression", template: "match ${value} {\n\t${} => ${},\n}" },
  ],
  python: [
    { label: "def", detail: "function", template: "def ${name}(${}):\n\t${}" },
    { label: "class", detail: "class", template: "class ${Name}:\n\tdef __init__(self):\n\t\t${}" },
    { label: "ifmain", detail: "main guard", template: 'if __name__ == "__main__":\n\t${}' },
    { label: "for", detail: "for loop", template: "for ${item} in ${items}:\n\t${}" },
  ],
  c: [
    { label: "main", detail: "main function", template: "int main(int argc, char **argv) {\n\t${}\n\treturn 0;\n}" },
    { label: "for", detail: "for loop", template: "for (int ${i} = 0; ${i} < ${n}; ${i}++) {\n\t${}\n}" },
  ],
  cpp: [
    { label: "main", detail: "main function", template: "int main(int argc, char **argv) {\n\t${}\n\treturn 0;\n}" },
    { label: "for", detail: "range for", template: "for (const auto &${item} : ${items}) {\n\t${}\n}" },
    { label: "class", detail: "class", template: "class ${Name} {\npublic:\n\t${Name}() = default;\n\t${}\n};" },
  ],
  javascript: [
    { label: "fn", detail: "function", template: "function ${name}(${}) {\n\t${}\n}" },
    { label: "log", detail: "console.log", template: "console.log(${})" },
    { label: "afn", detail: "arrow function", template: "const ${name} = (${}) => {\n\t${}\n}" },
  ],
  typescript: [
    { label: "fn", detail: "function", template: "function ${name}(${}): ${void} {\n\t${}\n}" },
    { label: "iface", detail: "interface", template: "interface ${Name} {\n\t${}\n}" },
    { label: "log", detail: "console.log", template: "console.log(${})" },
  ],
  html: [
    { label: "html5", detail: "HTML5 skeleton", template: '<!doctype html>\n<html lang="en">\n<head>\n\t<meta charset="utf-8" />\n\t<title>${title}</title>\n</head>\n<body>\n\t${}\n</body>\n</html>' },
    { label: "div", detail: "div element", template: '<div class="${}">${}</div>' },
  ],
  css: [
    { label: "flex", detail: "flex container", template: "display: flex;\nalign-items: center;\njustify-content: center;" },
  ],
};

function keywordSource(ext: string): CompletionSource | null {
  const keywords = KEYWORDS[ext] ?? [];
  const snippets = (SNIPPETS[ext] ?? []).map((s) =>
    snippetCompletion(s.template, {
      label: s.label,
      detail: s.detail,
      type: "text",
    }),
  );
  const options = [...keywords, ...snippets];
  return options.length ? completeFromList(options) : null;
}

// ---------------------------------------------------------------------------
// LSP completion source
// ---------------------------------------------------------------------------

const KIND_TYPES: Record<number, string> = {
  2: "method",
  3: "function",
  4: "function",
  5: "property",
  6: "variable",
  7: "class",
  8: "class",
  9: "namespace",
  10: "property",
  11: "constant",
  12: "constant",
  13: "class",
  14: "keyword",
  15: "text",
  17: "text",
  18: "text",
  20: "constant",
  21: "constant",
  22: "class",
  23: "text",
  24: "operator",
  25: "class",
};

/** LSP snippets use `${1:name}` placeholders that CodeMirror can't parse. */
function stripSnippet(text: string): string {
  return text
    .replace(/\$\{\d+:([^}]*)\}/g, "$1")
    .replace(/\$\{\d+\}/g, "")
    .replace(/\$\d+/g, "");
}

function toCompletion(item: LspCompletionItem): Completion {
  const insert = item.insertText ?? item.label;
  const completion: Completion = {
    label: item.label,
    type: KIND_TYPES[item.kind ?? 0] ?? "text",
    detail: item.detail,
    info: item.documentation,
    sortText: item.sortText,
  };
  if (item.insertTextFormat === 2) {
    completion.apply = stripSnippet(insert);
  } else if (insert !== item.label) {
    completion.apply = insert;
  }
  return completion;
}

const WORD_BEFORE = /[A-Za-z_$][\w$]*$/;

function lspSource(path: string, bridge: LspBridge): CompletionSource {
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    const word = context.matchBefore(WORD_BEFORE);
    if (!word && !context.explicit) return null;

    const line = context.state.doc.lineAt(context.pos);
    const items = await bridge.completion(
      path,
      line.number - 1,
      context.pos - line.from,
    );
    if (!items.length) return null;

    return {
      from: word ? word.from : context.pos,
      options: items.map(toCompletion),
      validFor: /^[\w$]*$/,
    };
  };
}

// ---------------------------------------------------------------------------
// Hover
// ---------------------------------------------------------------------------

/** Strip the small subset of Markdown language servers use in hover text. */
function trimHover(text: string): string {
  const cleaned = text
    .replace(/```[\w-]*\n?/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|\s)\*([^*\n]+)\*/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned.length > 900 ? `${cleaned.slice(0, 900)}…` : cleaned;
}

function hoverExtension(path: string, bridge: LspBridge): Extension {
  return hoverTooltip(
    async (view, pos) => {
      const line = view.state.doc.lineAt(pos);
      const contents = await bridge.hover(path, line.number - 1, pos - line.from);
      if (!contents) return null;

      const word = view.state.wordAt(pos);
      return {
        pos: word ? word.from : pos,
        end: word ? word.to : pos,
        above: true,
        create() {
          const dom = document.createElement("div");
          dom.className = "cm-lsp-hover";
          dom.textContent = trimHover(contents);
          return { dom };
        },
      };
    },
    { hoverTime: 350 },
  );
}

// ---------------------------------------------------------------------------
// Public builder
// ---------------------------------------------------------------------------

export function intelligenceExtension(
  path: string | null,
  ext: string,
  bridge: LspBridge,
  autocomplete: boolean,
): Extension {
  const sources: CompletionSource[] = [];
  if (path && autocomplete) sources.push(lspSource(path, bridge));
  if (autocomplete) {
    sources.push(completeAnyWord);
    const keywords = keywordSource(ext);
    if (keywords) sources.push(keywords);
  }

  const extensions: Extension[] = [];
  if (sources.length) {
    extensions.push(
      autocompletion({
        override: sources,
        activateOnTyping: true,
        icons: true,
        activateOnTypingDelay: 60,
      }),
    );
  }
  if (path) extensions.push(hoverExtension(path, bridge));
  return extensions;
}
