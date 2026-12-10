import { scopeChipDetail, scopeChipText, type SessionView } from "../session.ts";

/** The chip in the top navigation and the status bar. */
export function ScopeChip({ session }: { session: SessionView | null }) {
  const enabled = session?.localScopeEnabled === true;
  return (
    <span
      className={`scope-chip ${enabled ? "scope-chip-on" : "scope-chip-off"}`}
      title={scopeChipDetail(session)}
    >
      <span className="scope-chip-dot" aria-hidden="true" />
      <span>{enabled ? "Local scope" : "Local scope off"}</span>
      <span className="visually-hidden">. {scopeChipDetail(session)}</span>
    </span>
  );
}

/** A screen reader reads this single text. */
export function chipLabel(session: SessionView | null): string {
  return `${scopeChipText(session)}. ${scopeChipDetail(session)}`;
}
