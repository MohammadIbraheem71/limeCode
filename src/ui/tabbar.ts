import type { Tab } from "../editor";

export function renderTabbar(
  container: HTMLElement,
  tabs: Tab[],
  activePath: string | null,
  onActivate: (path: string) => void,
  onClose: (path: string) => void,
) {
  container.replaceChildren();

  for (const tab of tabs) {
    const el = document.createElement("div");
    el.className = "tab";
    if (tab.path === activePath) el.classList.add("active");
    if (tab.external) el.classList.add("external");
    el.title = tab.path;
    el.addEventListener("click", () => onActivate(tab.path));

    if (tab.external) {
      const warn = document.createElement("span");
      warn.className = "tab-icon";
      warn.textContent = "⟳";
      warn.title = "Changed on disk";
      el.append(warn);
    }

    const label = document.createElement("span");
    label.className = "tab-name";
    label.textContent = tab.name;

    const dot = document.createElement("span");
    dot.className = "tab-dot";
    dot.classList.toggle("on", tab.dirty);

    const close = document.createElement("button");
    close.className = "tab-close";
    close.textContent = "×";
    close.title = "Close (Ctrl+W)";
    close.addEventListener("click", (event) => {
      event.stopPropagation();
      onClose(tab.path);
    });

    el.append(label, dot, close);
    container.append(el);
  }
}
