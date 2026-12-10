/** First-run note (Section 25.10, Phase 7). Show one time, then stay away. */

const STORAGE_KEY = "mapper.firstRunSeen";

type ReadableStorage = Pick<Storage, "getItem">;
type WritableStorage = Pick<Storage, "setItem">;

export function shouldShowFirstRunNote(storage: ReadableStorage | null): boolean {
  if (storage === null) {
    return true;
  }
  try {
    return storage.getItem(STORAGE_KEY) !== "1";
  } catch {
    return true;
  }
}

export function markFirstRunSeen(storage: WritableStorage | null): void {
  if (storage === null) {
    return;
  }
  try {
    storage.setItem(STORAGE_KEY, "1");
  } catch {
    // A blocked storage must not stop the app.
  }
}
