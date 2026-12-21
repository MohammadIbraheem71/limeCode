import { indexWorkspace } from "./fs";

/**
 * Cached, gitignore-aware list of workspace files. Rebuilds happen off the UI
 * thread in Rust and are debounced from the watcher so a burst of saves does
 * not rescan the tree for every single event.
 */
export class FileIndex {
  private root: string | null = null;
  private files: string[] = [];
  private timer: number | undefined;
  private generation = 0;

  setRoot(root: string | null): void {
    this.root = root;
    this.files = [];
    void this.rebuild();
  }

  scheduleRebuild(delay = 700): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.rebuild(), delay);
  }

  private async rebuild(): Promise<void> {
    const root = this.root;
    if (!root) return;
    const generation = ++this.generation;
    try {
      const files = await indexWorkspace(root);
      if (generation === this.generation) this.files = files;
    } catch {
      // Keep the previous index; the palette simply shows fewer results.
    }
  }

  get all(): readonly string[] {
    return this.files;
  }

  resolve(relative: string): string {
    const root = this.root?.replace(/\/+$/, "") ?? "";
    return root ? `${root}/${relative}` : relative;
  }
}
