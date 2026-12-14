import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { oneDark } from "@codemirror/theme-one-dark";

const welcome = `// Welcome to limeCode
// A blazing-fast, lightweight editor.
//
// M0: editor mounted. Next up: file tree, tabs, and LSP.

fn main() {
    println!("hello, limeCode");
}
`;

const posEl = document.getElementById("status-pos")!;
const langEl = document.getElementById("status-lang")!;

const view = new EditorView({
  state: EditorState.create({
    doc: welcome,
    extensions: [
      basicSetup,
      oneDark,
      EditorView.updateListener.of((update) => {
        if (!update.selectionSet && !update.docChanged) return;
        const head = update.state.selection.main.head;
        const line = update.state.doc.lineAt(head);
        posEl.textContent = `Ln ${line.number}, Col ${head - line.from + 1}`;
      }),
    ],
  }),
  parent: document.getElementById("editor")!,
});

langEl.textContent = "Rust";
view.focus();
