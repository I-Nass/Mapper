import { useEffect, useMemo, useRef, useState } from "react";

import type { CrawlResult } from "../../core/discovery/crawler.ts";
import type { SessionView } from "../session.ts";
import type { TabId } from "./TopNav.tsx";

interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  onSelect: () => void;
}

const NAV_TABS: ReadonlyArray<{ id: TabId; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "new", label: "New scan" },
  { id: "structure", label: "Structure" },
  { id: "visual", label: "Visual" },
  { id: "resources", label: "Resources" },
  { id: "endpoints", label: "Endpoints" },
  { id: "technology", label: "Technology" },
  { id: "design", label: "Design" },
  { id: "findings", label: "Findings" },
  { id: "history", label: "Scan History" },
  { id: "reports", label: "Reports" },
  { id: "help", label: "Help" },
];

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onTab: (tab: TabId) => void;
  onSelectRoute: (route: string) => void;
  onOpenSession: (session: SessionView) => void;
  crawl: CrawlResult | null;
  sessions: readonly SessionView[];
}

export function CommandPalette({
  open,
  onClose,
  onTab,
  onSelectRoute,
  onOpenSession,
  crawl,
  sessions,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const all: CommandItem[] = [];
    for (const t of NAV_TABS) {
      all.push({
        id: `tab:${t.id}`,
        group: "Views",
        label: t.label,
        hint: "Jump to tab",
        onSelect: () => onTab(t.id),
      });
    }
    for (const r of (crawl?.routes ?? []).slice(0, 120)) {
      all.push({
        id: `route:${r.path}`,
        group: "Routes",
        label: r.path,
        hint: `${r.confidence} · ${r.source}`,
        onSelect: () => onSelectRoute(r.path),
      });
    }
    for (const e of (crawl?.endpoints ?? []).slice(0, 80)) {
      all.push({
        id: `ep:${e.method}:${e.url}`,
        group: "Endpoints",
        label: `${e.method} ${e.url}`,
        hint: e.kind,
        onSelect: () => onTab("endpoints"),
      });
    }
    for (const f of (crawl?.findings ?? []).slice(0, 60)) {
      all.push({
        id: `finding:${f.title}:${f.sourceUrl ?? ""}`,
        group: "Findings",
        label: f.title,
        hint: `${f.severity} · ${f.category}`,
        onSelect: () => onTab("findings"),
      });
    }
    for (const s of sessions.slice(-20).reverse()) {
      all.push({
        id: `session:${s.sessionId}`,
        group: "Sessions",
        label: s.targetUrl,
        hint: s.localScopeEnabled ? "Local scope" : "Public scope",
        onSelect: () => onOpenSession(s),
      });
    }
    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, 30);
    return all
      .filter((item) => item.label.toLowerCase().includes(q) || (item.hint ?? "").toLowerCase().includes(q) || item.group.toLowerCase().includes(q))
      .slice(0, 40);
  }, [crawl, sessions, query, onTab, onSelectRoute, onOpenSession]);

  if (!open) return null;

  const choose = (item: CommandItem) => {
    onClose();
    item.onSelect();
  };

  return (
    <div
      className="cmd-palette-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Quick command palette"
      onClick={onClose}
    >
      <div className="cmd-palette" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          type="search"
          className="cmd-palette-input"
          placeholder="Jump to a tab, route, endpoint, finding, or session…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              onClose();
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((i) => Math.min(items.length - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter" && items[activeIndex]) {
              e.preventDefault();
              choose(items[activeIndex]);
            }
          }}
        />
        <ul className="cmd-list" role="listbox">
          {items.length === 0 ? (
            <li className="cmd-empty">No matching tabs, routes, endpoints, or findings.</li>
          ) : (
            items.map((item, idx) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={`cmd-item ${idx === activeIndex ? "cmd-item-active" : ""}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => choose(item)}
                >
                  <span className="kind-badge">{item.group}</span>
                  <span className="cmd-label">{item.label}</span>
                  {item.hint ? <span className="cmd-hint">{item.hint}</span> : null}
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}
