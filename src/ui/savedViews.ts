const PREFIX = "mapper.saved-view.";

export function readSavedView<T>(name: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(`${PREFIX}${name}`);
    return raw === null ? fallback : { ...fallback, ...JSON.parse(raw) } as T;
  } catch {
    return fallback;
  }
}

export function writeSavedView<T extends object>(name: string, value: T): void {
  try { window.localStorage.setItem(`${PREFIX}${name}`, JSON.stringify(value)); } catch { /* Storage can be unavailable or full. */ }
}
