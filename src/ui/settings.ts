import { normalizeSettings, type Settings } from "../settings";

export interface SettingsUI {
  setValues(settings: Settings): void;
  open(): void;
  close(): void;
}

export function initSettingsUI(
  initial: Settings,
  onChange: (settings: Settings) => void,
): SettingsUI {
  const overlay = document.getElementById("settings")!;
  const themeSelect = document.getElementById("set-theme") as HTMLSelectElement;
  const fontInput = document.getElementById("set-font") as HTMLInputElement;
  const tabInput = document.getElementById("set-tab") as HTMLInputElement;
  const wrapInput = document.getElementById("set-wrap") as HTMLInputElement;
  const autoInput = document.getElementById("set-autocomplete") as HTMLInputElement;
  const openButton = document.getElementById("settings-btn")!;
  const closeButton = document.getElementById("settings-close")!;

  function sync(settings: Settings) {
    themeSelect.value = settings.theme;
    fontInput.value = String(settings.fontSize);
    tabInput.value = String(settings.tabSize);
    wrapInput.checked = settings.wordWrap;
    autoInput.checked = settings.autocomplete;
  }

  function read(): Settings {
    return normalizeSettings({
      theme: themeSelect.value === "light" ? "light" : "dark",
      fontSize: Number(fontInput.value),
      tabSize: Number(tabInput.value),
      wordWrap: wrapInput.checked,
      autocomplete: autoInput.checked,
    });
  }

  function emit() {
    onChange(read());
    sync(read());
  }

  themeSelect.addEventListener("change", emit);
  fontInput.addEventListener("change", emit);
  tabInput.addEventListener("change", emit);
  wrapInput.addEventListener("change", emit);
  autoInput.addEventListener("change", emit);

  function open() {
    overlay.classList.remove("hidden");
  }
  function close() {
    overlay.classList.add("hidden");
  }

  openButton.addEventListener("click", open);
  closeButton.addEventListener("click", close);
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) close();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  });

  sync(initial);
  return { setValues: sync, open, close };
}
