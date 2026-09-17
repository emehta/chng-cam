export type Settings = {
  trail: number;
  brightness: number;
  sensitivity: number;
  weight: number;
  detail: number;
  turbulence: number;
};

export type SettingKey = keyof Settings;

export const DEFAULT_SETTINGS: Settings = {
  trail: 0.5,
  brightness: 0.5,
  sensitivity: 0.5,
  weight: 0.5,
  detail: 0.5,
  turbulence: 0.5,
};

export const SLIDERS: ReadonlyArray<{ key: SettingKey; label: string; low: string; high: string }> = [
  { key: "trail", label: "Trail Duration", low: "Crisp", high: "Ghostly" },
  { key: "brightness", label: "Dot Opacity", low: "Subtle", high: "Bold" },
  { key: "sensitivity", label: "Motion Sensitivity", low: "Large gestures", high: "Subtle shifts" },
  { key: "weight", label: "Dot Size", low: "Fine", high: "Heavy" },
  { key: "detail", label: "Detail Level", low: "Sparse", high: "Dense" },
  { key: "turbulence", label: "Flow Turbulence", low: "Smooth", high: "Turbulent" },
];

const STORAGE_KEY = "reflections:settings";

export function loadSettings(): Settings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return DEFAULT_SETTINGS;
    const next = { ...DEFAULT_SETTINGS };
    for (const { key } of SLIDERS) {
      const value = (parsed as Record<string, unknown>)[key];
      if (typeof value === "number" && Number.isFinite(value)) {
        next[key] = Math.min(1, Math.max(0, value));
      }
    }
    return next;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage unavailable (private mode, quota); settings just won't persist.
  }
}
