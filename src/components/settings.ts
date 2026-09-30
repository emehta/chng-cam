export const APP_NAME = "CHNG Cam";

export type Settings = {
  trail: number;
  brightness: number;
  sensitivity: number;
  weight: number;
  detail: number;
  turbulence: number;
};

export type SettingKey = keyof Settings;

/*
 * The owner's tuning, so a first visit opens the way they had to set it by
 * hand: finer, denser dots that pick up small movements, a little more ghost
 * in the trail, softer ink, and more flow. At this detail a 1512px-wide laptop
 * screen is about 49,000 cells, under the engine's MAX_CELLS valve.
 */
export const DEFAULT_SETTINGS: Settings = {
  trail: 0.7,
  brightness: 0.35,
  sensitivity: 0.85,
  weight: 0.2,
  detail: 0.85,
  turbulence: 0.7,
};

export const SLIDERS: ReadonlyArray<{ key: SettingKey; label: string; low: string; high: string }> = [
  { key: "trail", label: "Trail Duration", low: "Crisp", high: "Ghostly" },
  { key: "brightness", label: "Dot Opacity", low: "Subtle", high: "Bold" },
  { key: "sensitivity", label: "Motion Sensitivity", low: "Large gestures", high: "Subtle shifts" },
  { key: "weight", label: "Dot Size", low: "Fine", high: "Heavy" },
  { key: "detail", label: "Detail Level", low: "Sparse", high: "Dense" },
  { key: "turbulence", label: "Flow Turbulence", low: "Smooth", high: "Turbulent" },
];

// The storage keys keep the name the app had when they were first written, so saved settings survive renames.
const STORAGE_KEY = "chng-camera:settings";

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

/*
 * Light is white paper and black dots, dark is black paper and white dots.
 * Kept apart from the sliders so Reset to Defaults never flips the page.
 */
export type Appearance = "light" | "dark";

export const DEFAULT_APPEARANCE: Appearance = "light";

export const APPEARANCE_STORAGE_KEY = "chng-camera:appearance";

/* What the engine paints with in each appearance. */
export const PALETTES: Record<Appearance, { paper: [number, number, number]; ink: string }> = {
  light: { paper: [255, 255, 255], ink: "#000000" },
  dark: { paper: [0, 0, 0], ink: "#ffffff" },
};

const appearanceListeners = new Set<() => void>();
/* The choice when storage refuses it, so the page still follows the buttons. */
let memoryAppearance: Appearance | null = null;

export function readAppearance(): Appearance {
  try {
    return window.localStorage.getItem(APPEARANCE_STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export function writeAppearance(appearance: Appearance): void {
  try {
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, appearance);
  } catch {
    // Storage unavailable; the choice holds until the tab closes.
    memoryAppearance = appearance;
  }
  appearanceListeners.forEach((listener) => listener());
}


export function appearanceSnapshot(): Appearance {
  return memoryAppearance ?? readAppearance();
}

export function subscribeAppearance(listener: () => void): () => void {
  appearanceListeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === APPEARANCE_STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    appearanceListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/*
 * The appearance lives on <html> as this attribute, which the component's
 * stylesheet reads. The page's pre-paint script sets it from storage before
 * the first frame, so a visitor who chose dark never sees a white one, and the
 * component keeps it in step afterwards and takes it off when it unmounts.
 */
export const APPEARANCE_ATTRIBUTE = "data-chng-appearance";

/* The paper as a CSS colour, for the pre-paint frame and the canvas. */
export function paperCss(appearance: Appearance): string {
  return `rgb(${PALETTES[appearance].paper.join(", ")})`;
}
