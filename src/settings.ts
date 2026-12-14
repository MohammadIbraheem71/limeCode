import { invoke } from "@tauri-apps/api/core";

export type ThemeName = "dark" | "light";

export interface Settings {
  theme: ThemeName;
  fontSize: number;
  tabSize: number;
  wordWrap: boolean;
  autocomplete: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "dark",
  fontSize: 14,
  tabSize: 2,
  wordWrap: false,
  autocomplete: true,
};

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

export function normalizeSettings(input: Partial<Settings> | null): Settings {
  return {
    theme: input?.theme === "light" ? "light" : "dark",
    fontSize: clamp(input?.fontSize, 10, 28, DEFAULT_SETTINGS.fontSize),
    tabSize: clamp(input?.tabSize, 1, 8, DEFAULT_SETTINGS.tabSize),
    wordWrap: Boolean(input?.wordWrap),
    autocomplete: input?.autocomplete === false ? false : true,
  };
}

export async function loadSettings(): Promise<Settings> {
  try {
    const raw = await invoke<string | null>("load_settings");
    if (!raw) return { ...DEFAULT_SETTINGS };
    return normalizeSettings(JSON.parse(raw) as Partial<Settings>);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(settings: Settings): Promise<void> {
  try {
    await invoke("save_settings", { json: JSON.stringify(settings, null, 2) });
  } catch {
    // Persistence is best-effort; the session still works without it.
  }
}
