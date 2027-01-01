import type { DiscoveryMode } from "../core/discovery/modes.ts";
import type { ClientProfileId } from "../core/net/clientProfiles.ts";

export interface MapperPreferences {
  requestProfile: ClientProfileId;
  defaultMode: DiscoveryMode;
  theme?: "light" | "dark";
}
const KEY = "mapper.preferences.v1";
const DEFAULTS: MapperPreferences = { requestProfile: "mapper", defaultMode: "js", theme: "light" };

export function loadPreferences(storage: Storage | null = safeStorage()): MapperPreferences {
  if (!storage) return DEFAULTS;
  try {
    const value = JSON.parse(storage.getItem(KEY) ?? "null") as Partial<MapperPreferences> | null;
    return {
      requestProfile: value?.requestProfile === "desktop-chromium" || value?.requestProfile === "android-phone" || value?.requestProfile === "iphone-safari-like" ? value.requestProfile : "mapper",
      defaultMode: value?.defaultMode === "direct" || value?.defaultMode === "links" || value?.defaultMode === "js" || value?.defaultMode === "deep" ? value.defaultMode : DEFAULTS.defaultMode,
      theme: value?.theme === "dark" ? "dark" : "light",
    };
  } catch {
    return DEFAULTS;
  }
}

export function savePreferences(preferences: MapperPreferences, storage: Storage | null = safeStorage()): void {
  storage?.setItem(KEY, JSON.stringify(preferences));
}

export function applyTheme(theme: "light" | "dark"): void {
  try {
    document.documentElement.dataset.theme = theme;
  } catch {
    // Non-DOM test environment.
  }
}

function safeStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}
