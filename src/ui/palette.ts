import { fuzzyMatch } from "../fuzzy";

export interface PaletteItem {
  label: string;
  detail?: string;
  icon?: string;
  run: () => void | Promise<void>;
}

interface ScoredItem {
  item: PaletteItem;
  indices: number[];
  score: number;
}

function highlighted(text: string, indices: number[]): DocumentFragment {
  const fragment = document.createDocumentFragment();
  let position = 0;
  for (const index of indices) {
    if (index < position) continue;
    if (index > position) {
      fragment.append(document.createTextNode(text.slice(position, index)));
    }
    const mark = document.createElement("span");
    mark.className = "match";
    mark.textContent = text[index];
    fragment.append(mark);
    position = index + 1;
  }
  fragment.append(document.createTextNode(text.slice(position)));
  return fragment;
}

/** Shared quick-open / command modal. */
export class Palette {
  private overlay: HTMLElement;
  private input: HTMLInputElement;
  private list: HTMLElement;
  private count: HTMLElement;
  private source: PaletteItem[] = [];
  private matches: ScoredItem[] = [];
  private selected = 0;
  private onClose: (() => void) | null;

  constructor(onClose?: () => void) {
    this.overlay = document.getElementById("palette")!;
    this.input = document.getElementById("palette-input") as HTMLInputElement;
    this.list = document.getElementById("palette-list")!;
    this.count = document.getElementById("palette-count")!;
    this.onClose = onClose ?? null;

    this.input.addEventListener("input", () => this.render());
    this.input.addEventListener("keydown", (event) => {
      switch (event.key) {
        case "ArrowDown":
          event.preventDefault();
          this.select(this.selected + 1);
          break;
        case "ArrowUp":
          event.preventDefault();
          this.select(this.selected - 1);
          break;
        case "PageDown":
          event.preventDefault();
          this.select(this.selected + 8);
          break;
        case "PageUp":
          event.preventDefault();
          this.select(this.selected - 8);
          break;
        case "Enter":
          event.preventDefault();
          this.choose(this.selected);
          break;
        case "Escape":
          event.preventDefault();
          this.close();
          break;
      }
    });
    this.list.addEventListener("click", (event) => {
      const row = (event.target as HTMLElement).closest<HTMLElement>(".palette-row");
      if (!row) return;
      this.choose(Number(row.dataset.index));
    });
    this.overlay.addEventListener("mousedown", (event) => {
      if (event.target === this.overlay) this.close();
    });
    window.addEventListener(
      "keydown",
      (event) => {
        if (this.isOpen && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          this.close();
        }
      },
      true,
    );
  }

  get isOpen(): boolean {
    return !this.overlay.classList.contains("hidden");
  }

  open(items: PaletteItem[], placeholder: string): void {
    this.source = items;
    this.input.value = "";
    this.input.placeholder = placeholder;
    this.overlay.classList.remove("hidden");
    this.render();
    this.input.focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.overlay.classList.add("hidden");
    this.onClose?.();
  }

  private render(): void {
    const query = this.input.value;
    const matches: ScoredItem[] = [];
    for (const item of this.source) {
      const result = fuzzyMatch(query, item.label);
      if (result) matches.push({ item, indices: result.indices, score: result.score });
    }
    matches.sort((a, b) => b.score - a.score || a.item.label.length - b.item.label.length);
    this.matches = matches.slice(0, 50);
    this.selected = 0;

    this.list.replaceChildren();
    if (!this.matches.length) {
      const empty = document.createElement("div");
      empty.className = "palette-empty";
      empty.textContent = "No matches";
      this.list.append(empty);
    }
    this.matches.forEach((match, index) => {
      const row = document.createElement("div");
      row.className = "palette-row";
      row.dataset.index = String(index);

      const label = document.createElement("span");
      label.className = "palette-label";
      label.append(highlighted(match.item.label, match.indices));
      row.append(label);

      if (match.item.detail) {
        const detail = document.createElement("span");
        detail.className = "palette-detail";
        detail.textContent = match.item.detail;
        row.append(detail);
      }
      this.list.append(row);
    });
    this.count.textContent = `${this.matches.length}`;
    this.select(0);
  }

  private select(index: number): void {
    if (!this.matches.length) return;
    this.selected = Math.max(0, Math.min(this.matches.length - 1, index));
    [...this.list.children].forEach((child, position) => {
      child.classList.toggle("selected", position === this.selected);
    });
    (this.list.children[this.selected] as HTMLElement | undefined)?.scrollIntoView({
      block: "nearest",
    });
  }

  private choose(index: number): void {
    const match = this.matches[index];
    if (!match) return;
    this.close();
    void match.item.run();
  }
}
