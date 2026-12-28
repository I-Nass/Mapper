import type { DiscoveryMode } from "../core/discovery/modes.ts";

export type RequestProfileId = "mapper" | "chrome" | "firefox" | "safari";
export interface MapperPreferences {
  requestProfile: RequestProfileId;
  defaultMode: DiscoveryMode;
}
const KEY = "mapper.preferences.v1";
const DEFAULTS: MapperPreferences = { requestProfile: "mapper", defaultMode: "js" };

export function loadPreferences(storage: Storage | null = safeStorage()): MapperPreferences {
  if (!storage) return DEFAULTS;
  try {
    const value = JSON.parse(storage.getItem(KEY) ?? "null") as Partial<MapperPreferences> | null;
    return {
      requestProfile: value?.requestProfile === "chrome" || value?.requestProfile === "firefox" || value?.requestProfile === "safari" ? value.requestProfile : "mapper",
      defaultMode: value?.defaultMode === "direct" || value?.defaultMode === "links" || value?.defaultMode === "js" || value?.defaultMode === "deep" ? value.defaultMode : DEFAULTS.defaultMode,
    };
  } catch {
    return DEFAULTS;
  }
}

export function savePreferences(preferences: MapperPreferences, storage: Storage | null = safeStorage()): void {
  storage?.setItem(KEY, JSON.stringify(preferences));
}

function safeStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}
