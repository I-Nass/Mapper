import { useEffect, useMemo, useRef, useState } from "react";

import type { AiContextItem } from "../../core/ai/assistant.ts";
import type { CrawlResult } from "../../core/discovery/crawler.ts";
import {
  searchGlobalEvidence,
  type GlobalHitKind,
  type GlobalSearchHit,
} from "../../core/evidence/globalSearch.ts";
import type { SessionView } from "../session.ts";
import type { TabId } from "./TopNav.tsx";

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  session: SessionView | null;
  crawl: CrawlResult | null;
  onTab: (tab: TabId) => void;
  onSelectRoute: (route: string) => void;
  onSendToAi?: (item: AiContextItem) => void;
  onDecodeValue?: (value: string) => void;
}

export function GlobalSearchModal({
  open,
  onClose,
  session,
  crawl,
  onTab,
  onSelectRoute,
  onSendToAi,
  onDecodeValue,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | GlobalHitKind>("all");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const allHits = useMemo(
    () =>
      open
        ? searchGlobalEvidence({
            query,
            crawl,
            domainSummary: session?.domainSummary ?? null,
            sshSummary: session?.sshSummary ?? null,
          })
        : [],
    [open, query, crawl, session],
  );

  const hits = useMemo(
    () => (kindFilter === "all" ? allHits : allHits.filter((h) => h.kind === kindFilter)),
    [allHits, kindFilter],
  );

  if (!open) return null;

  function jumpTo(hit: GlobalSearchHit) {
    onClose();
    if (hit.kind === "route" && hit.routePath) onSelectRoute(hit.routePath);
    else if (hit.kind === "finding" || hit.kind === "indicator") onTab("findings");
    else if (hit.kind === "endpoint") onTab("endpoints");
    else if (hit.kind === "source") onTab("resources");
    else onTab("overview");
  }

  return (
    <div
      className="cmd-palette-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Global Evidence Search"
      onClick={onClose}
    >
      <div className="workbench-modal" onClick={(e) => e.stopPropagation()}>
        <div className="visual-pane-header">
          <strong>Global Evidence Search (Ctrl+Shift+F)</strong>
          <button type="button" className="button button-compact button-secondary" onClick={onClose}>
            Close
          </button>
        </div>
        <input
          ref={inputRef}
          type="search"
          className="endpoint-search"
          style={{ width: "100%", marginTop: "0.45rem" }}
          placeholder="Search across JS/HTML/CSS bodies, source maps, findings, CWE indicators, endpoints, routes, Domain & SSH…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
          }}
        />

        <div className="view-toggle" style={{ marginTop: "0.55rem" }} role="group" aria-label="Filter search hits">
          {(
            [
              ["all", `All (${allHits.length})`],
              ["source", "Sources"],
              ["finding", "Findings"],
              ["indicator", "Indicators"],
              ["endpoint", "Endpoints"],
              ["route", "Routes"],
              ["domain-ssh", "Domain / SSH"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`button button-compact ${kindFilter === id ? "button-primary" : "button-secondary"}`}
              onClick={() => setKindFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div style={{ maxHeight: "55vh", overflowY: "auto", marginTop: "0.6rem" }}>
          {query.trim().length < 2 ? (
            <p className="panel-note">Type at least 2 characters to search across the entire session.</p>
          ) : hits.length === 0 ? (
            <p className="empty-state">No matches found for “{query}”.</p>
          ) : (
            <ul className="result-list">
              {hits.map((hit) => (
                <li key={hit.id} style={{ padding: "0.5rem 0", borderBottom: "1px solid var(--line)" }}>
                  <div className="visual-pane-header" style={{ flexWrap: "wrap", gap: "0.4rem" }}>
                    <span>
                      <span className="kind-badge">{hit.kind}</span> <strong>{hit.title}</strong>
                    </span>
                    <div style={{ display: "flex", gap: "0.3rem" }}>
                      <button type="button" className="button button-compact button-secondary" onClick={() => jumpTo(hit)}>
                        Open tab
                      </button>
                      {onDecodeValue ? (
                        <button
                          type="button"
                          className="button button-compact button-secondary"
                          onClick={() => {
                            onClose();
                            onDecodeValue(hit.snippet);
                          }}
                        >
                          Decode
                        </button>
                      ) : null}
                      {onSendToAi ? (
                        <button
                          type="button"
                          className="button button-compact button-secondary"
                          onClick={() => {
                            onClose();
                            onSendToAi({
                              id: `gsearch:${hit.id}`,
                              kind: hit.kind === "domain-ssh" ? "session" : hit.kind === "route" ? "session" : hit.kind,
                              title: hit.title,
                              content: `Location: ${hit.location}\nSnippet: ${hit.snippet}`,
                            });
                          }}
                        >
                          Send to AI
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <p className="panel-note cell-url" style={{ margin: "0.2rem 0" }}>{hit.location}</p>
                  <code style={{ fontSize: "0.8rem", display: "block", wordBreak: "break-all" }}>{hit.snippet}</code>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
