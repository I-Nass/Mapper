import { ScopeChip, chipLabel } from "./ScopeChip.tsx";
import type { SessionView } from "../session.ts";

export function StatusBar({ session }: { session: SessionView | null }) {
  return (
    <footer className="status-bar">
      <span className="status-target">
        {session === null ? "No session" : session.targetUrl}
      </span>
      {session !== null ? (
        <span className="status-scope" aria-label={chipLabel(session)}>
          <ScopeChip session={session} />
          <span className="status-policy">Policy {session.policyVersion}</span>
        </span>
      ) : (
        <span className="status-policy">Policy 1.0</span>
      )}
    </footer>
  );
}
