import { useMemo } from "react";

import { detectTechnologies } from "../../core/technology/detect.ts";
import type { CrawlResult } from "../../core/discovery/crawler.ts";
import type { ScanResult } from "../scanBrowser.ts";
import type { SessionView } from "../session.ts";

interface TechnologyProps {
  session: SessionView | null;
  result: ScanResult | null;
  crawl?: CrawlResult | null;
}

export function Technology({ session, result, crawl = null }: TechnologyProps) {
  const matches = useMemo(() => {
    if (result === null && crawl === null) {
      return [];
    }
    const seen = new Set<string>();
    const resources = [
      ...(result?.resources.map((resource) => ({ url: resource.url })) ?? []),
      ...(crawl?.resources.map((resource) => ({ url: resource.url })) ?? []),
    ].filter((resource) => {
      if (seen.has(resource.url)) {
        return false;
      }
      seen.add(resource.url);
      return true;
    });

    const bodies = crawl?.bodies ?? {};
    const jsParts: string[] = [];
    const cssParts: string[] = [];
    for (const resource of crawl?.resources ?? []) {
      const text = bodies[resource.url];
      if (typeof text !== "string") continue;
      if (resource.kind === "js") jsParts.push(text);
      if (resource.kind === "css") cssParts.push(text);
    }

    return detectTechnologies({
      html: result?.html,
      js: jsParts.join("\n"),
      css: cssParts.join("\n"),
      resources,
    });
  }, [result, crawl]);

  const hasData = result !== null || (crawl !== null && crawl.resources.length > 0);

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

      {!hasData ? (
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
