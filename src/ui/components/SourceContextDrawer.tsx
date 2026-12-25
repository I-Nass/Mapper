import { useEffect, useMemo, useRef, useState } from "react";

import { prettyPrintJs } from "../../core/analysis/prettyJs.ts";
import { CopyButton } from "./CopyButton.tsx";

interface SourceContextDrawerProps {
  sourceUrl: string;
  body: string | null;
  targetLine?: number | null;
  highlightText?: string | null;
  onClose: () => void;
  onTraceCodeFlow?: (query: string) => void;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function fileHintOf(url: string): string {
  const hashIdx = url.indexOf("#");
  const raw = hashIdx >= 0 ? url.slice(hashIdx + 1) : url;
  const parts = raw.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? raw;
}

export function SourceContextDrawer({
  sourceUrl,
  body,
  targetLine = null,
  highlightText = null,
  onClose,
  onTraceCodeFlow,
}: SourceContextDrawerProps) {
  const isSourceMapEntry = sourceUrl.includes(".map#");
  const isJsLike = /\.(?:js|mjs|cjs|jsx|ts|tsx)(?:[?#]|$)/i.test(sourceUrl) || isSourceMapEntry;
  const isMinified = useMemo(() => {
    if (!body || isSourceMapEntry) return false;
    const lines = body.split("\n");
    return lines.length < 15 && body.length > 600;
  }, [body, isSourceMapEntry]);

  const [pretty, setPretty] = useState<boolean>(isMinified);
  const [search, setSearch] = useState<string>("");
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setPretty(isMinified);
    setSearch("");
  }, [sourceUrl, isMinified]);

  const displayText = useMemo(() => {
    if (!body) return null;
    if (pretty && isJsLike) return prettyPrintJs(body, 60_000);
    return body.slice(0, 60_000);
  }, [body, pretty, isJsLike]);

  const lines = useMemo(() => (displayText ? displayText.split("\n") : []), [displayText]);

  const effectiveTargetLine = useMemo(() => {
    if (lines.length === 0) return null;
    if (!pretty && targetLine && targetLine > 0 && targetLine <= lines.length) {
      return targetLine;
    }
    const needle = (highlightText ?? "").trim();
    if (needle.length >= 4) {
      const lower = needle.toLowerCase();
      const idx = lines.findIndex((l) => l.toLowerCase().includes(lower));
      if (idx >= 0) return idx + 1;
    }
    return targetLine ?? null;
  }, [lines, pretty, targetLine, highlightText]);

  const searchHits = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q || lines.length === 0) return [] as number[];
    const hits: number[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].toLowerCase().includes(q)) hits.push(i + 1);
    }
    return hits;
  }, [lines, search]);

  const scrollToLine = (lineNum: number | null) => {
    if (!lineNum || !containerRef.current) return;
    const el = containerRef.current.querySelector(`[data-line="${lineNum}"]`);
    if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  useEffect(() => {
    if (effectiveTargetLine) {
      window.setTimeout(() => scrollToLine(effectiveTargetLine), 40);
    }
  }, [effectiveTargetLine, sourceUrl]);

  const renderHighlightedLine = (text: string) => {
    const q = search.trim();
    const hl = (highlightText ?? "").trim();
    const tokens = [q, hl].filter((t) => t.length >= 2);
    if (tokens.length === 0) return text;
    const regex = new RegExp(`(${tokens.map(escapeRegExp).join("|")})`, "gi");
    const parts = text.split(regex);
    return parts.map((part, idx) => {
      if (q && part.toLowerCase() === q.toLowerCase()) {
        return (
          <mark key={idx} className="ctx-search-hit">
            {part}
          </mark>
        );
      }
      if (hl && part.toLowerCase() === hl.toLowerCase()) {
        return (
          <mark key={idx} className="ctx-match">
            {part}
          </mark>
        );
      }
      return <span key={idx}>{part}</span>;
    });
  };

  return (
    <div className="resource-preview-drawer" role="region" aria-label="Source context preview">
      <div className="visual-pane-header" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
        <strong className="cell-url">
          Source: {sourceUrl}
          {effectiveTargetLine ? ` (line ${effectiveTargetLine})` : ""}
        </strong>
        <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
          <input
            type="search"
            className="endpoint-search"
            style={{ minWidth: "170px", padding: "0.28rem 0.5rem", fontSize: "0.82rem" }}
            aria-label="Find in file"
            placeholder="Find in file…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search.trim() !== "" ? (
            <button
              type="button"
              className="button button-secondary"
              disabled={searchHits.length === 0}
              onClick={() => scrollToLine(searchHits[0] ?? null)}
            >
              {searchHits.length} match{searchHits.length === 1 ? "" : "es"}
            </button>
          ) : null}
          {effectiveTargetLine ? (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => scrollToLine(effectiveTargetLine)}
            >
              Jump to match
            </button>
          ) : null}
          {isJsLike ? (
            <label className="structure-filter">
              <input type="checkbox" checked={pretty} onChange={(e) => setPretty(e.target.checked)} />
              Pretty-print JS
            </label>
          ) : null}
          {onTraceCodeFlow && isJsLike ? (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => onTraceCodeFlow(fileHintOf(sourceUrl))}
            >
              Trace in Code Flow →
            </button>
          ) : null}
          <CopyButton label={isSourceMapEntry ? "Copy source reference" : "Copy URL"} value={sourceUrl} />
          <button type="button" className="button button-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
      {displayText === null ? (
        <p className="panel-note">File body not retained in memory for this resource.</p>
      ) : (
        <div ref={containerRef} className="code-preview ctx-code-box">
          {lines.slice(0, 1200).map((line, i) => {
            const lineNum = i + 1;
            const isTarget = effectiveTargetLine === lineNum;
            const isSearchHit = searchHits.includes(lineNum);
            return (
              <div
                key={lineNum}
                data-line={lineNum}
                className={`ctx-line ${isTarget ? "ctx-line-hit" : isSearchHit ? "ctx-line-search" : ""}`}
              >
                <span className="ctx-line-num">{lineNum}</span>
                <span className="ctx-line-text">{renderHighlightedLine(line)}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
