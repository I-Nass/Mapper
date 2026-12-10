import { useMemo } from "react";

import { detectTechnologies } from "../../core/technology/detect.ts";
import type { ScanResult } from "../scanBrowser.ts";
import type { SessionView } from "../session.ts";

interface TechnologyProps {
  session: SessionView | null;
  result: ScanResult | null;
}

export function Technology({ session, result }: TechnologyProps) {
  const matches = useMemo(() => {
    if (result === null) {
      return [];
    }
    return detectTechnologies({
      html: result.html,
      resources: result.resources.map((resource) => ({ url: resource.url })),
    });
  }, [result]);

  if (session === null) {
    return (
      <section className="panel" aria-labelledby="technology-title">
        <h1 id="technology-title">Technology</h1>
        <p className="panel-note">Start a session to identify frontend technologies.</p>
      </section>
    );
  }

  return (
    <section className="panel" aria-labelledby="technology-title">
      <h1 id="technology-title">Technology</h1>
      <p className="panel-note">
        A match needs a signature. A file name alone does not declare a framework. Every match lists its evidence.
      </p>

      {result === null ? (
        <p className="empty-state">No scan data yet. Start a scan on the New scan tab.</p>
      ) : matches.length === 0 ? (
        <p className="empty-state">No technology signature matched.</p>
      ) : (
        <ul className="result-list technology-list">
          {matches.map((match) => (
            <li key={match.name}>
              <strong>{match.name}</strong>{" "}
              <span className={`confidence-badge confidence-${match.confidence}`}>{match.confidence}</span>
              <p className="panel-note">{match.category}. Evidence: {match.evidence.join(", ")}.</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
