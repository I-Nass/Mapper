import { useEffect, useMemo, useRef, useState } from "react";

import type { AiContextItem } from "../../core/ai/assistant.ts";
import { detectSourceLanguage, formatSourceWithParser, type SourceLanguage } from "../../core/analysis/formatSource.ts";
import { CopyButton } from "./CopyButton.tsx";

interface SourceContextDrawerProps {
  sourceUrl: string;
  body: string | null;
  targetLine?: number | null;
  highlightText?: string | null;
  onClose: () => void;
  onTraceCodeFlow?: (query: string) => void;
  onRefetchResource?: (url: string, maxResponseBytes: number) => Promise<unknown>;
  onSendToAi?: (item: AiContextItem) => void;
  truncated?: boolean;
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
  onRefetchResource,
  onSendToAi,
  truncated = false,
}: SourceContextDrawerProps) {
  const isSourceMapEntry = sourceUrl.includes(".map#");
  const captureLimitReached = Boolean(body && (truncated || body.length >= (isSourceMapEntry ? 128 * 1024 : 512 * 1024)));
  const detectedLanguage = useMemo(() => body ? detectSourceLanguage(sourceUrl, body) : "plain", [sourceUrl, body]);
  const isJsLike = detectedLanguage === "javascript" || isSourceMapEntry;
  const isMinified = useMemo(() => {
    if (!body || isSourceMapEntry) return false;
    const lines = body.split("\n");
    return lines.length < 15 && body.length > 600;
  }, [body, isSourceMapEntry]);

  const [pretty, setPretty] = useState<boolean>(isMinified);
  const [language, setLanguage] = useState<SourceLanguage>("auto");
  const [search, setSearch] = useState<string>("");
  const [refetchLimit, setRefetchLimit] = useState(5 * 1024 * 1024);
  const [refetching, setRefetching] = useState(false);
  const [refetchStatus, setRefetchStatus] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setPretty(isMinified);
    setLanguage("auto");
    setSearch("");
  }, [sourceUrl, isMinified]);

  const [formattedResult, setFormattedResult] = useState<{ text: string | null; error: string | null }>({ text: null, error: null });
  useEffect(() => {
    let active = true;
    if (!body) {
      setFormattedResult({ text: null, error: null });
      return () => { active = false; };
    }
    if (!pretty) {
      setFormattedResult({ text: body, error: null });
      return () => { active = false; };
    }
    setFormattedResult({ text: null, error: "Formatting captured source…" });
    void formatSourceWithParser(body, language).then((result) => {
      if (active) setFormattedResult({ text: result.text, error: result.notice });
    }).catch((error: unknown) => {
      if (active) setFormattedResult({ text: body, error: error instanceof Error ? error.message : String(error) });
    });
    return () => { active = false; };
  }, [body, pretty, language]);
  const displayText = formattedResult.text;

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
          {onRefetchResource ? <>
            <label className="structure-filter">Refetch cap <select aria-label="Refetch response size cap" value={refetchLimit} onChange={(event) => setRefetchLimit(Number(event.target.value))}><option value={5 * 1024 * 1024}>5 MB</option><option value={20 * 1024 * 1024}>20 MB</option></select></label>
            <button type="button" className="button button-secondary" disabled={refetching} onClick={() => { setRefetching(true); setRefetchStatus("Refetching this resource through the guarded fetch path…"); void onRefetchResource(sourceUrl.split("#")[0], refetchLimit).then(() => setRefetchStatus("Refetch complete. The refreshed body is shown below; the saved session snapshot was not replaced.")).catch((error: unknown) => setRefetchStatus(error instanceof Error ? error.message : String(error))).finally(() => setRefetching(false)); }}>{refetching ? "Refetching…" : "Refetch resource"}</button>
          </> : null}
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
          {body ? (
            <>
              <label className="structure-filter">
                Format as{" "}
                <select aria-label="Source format language" value={language} onChange={(event) => setLanguage(event.target.value as SourceLanguage)}>
                  <option value="auto">Auto ({detectedLanguage})</option>
                  <option value="javascript">JS / TS</option>
                  <option value="json">JSON</option>
                  <option value="css">CSS</option>
                  <option value="html">HTML / XML</option>
                  <option value="graphql">GraphQL</option>
                  <option value="plain">Plain text</option>
                </select>
              </label>
              <label className="structure-filter">
                <input type="checkbox" checked={pretty} onChange={(e) => setPretty(e.target.checked)} />
                Format source
              </label>
            </>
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
          {onSendToAi && body ? (
            <button
              type="button"
              className="button button-secondary"
              onClick={() =>
                onSendToAi({
                  id: `source:${sourceUrl}`,
                  kind: "source",
                  title: fileHintOf(sourceUrl),
                  content: `URL: ${sourceUrl}\n${effectiveTargetLine ? `Target line: ${effectiveTargetLine}\n` : ""}\n${(displayText ?? body).slice(0, 3500)}`,
                })
              }
            >
              Send to AI
            </button>
          ) : null}
          <CopyButton label={isSourceMapEntry ? "Copy source reference" : "Copy URL"} value={sourceUrl} />
          <button type="button" className="button button-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
      {refetchStatus ? <p className="panel-note" role="status">{refetchStatus}</p> : null}
      {displayText === null ? (
        <p className="panel-note">File body not retained in memory for this resource.</p>
      ) : (
        <>
        {formattedResult.error ? <p className="field-error" role="status">{formattedResult.error}</p> : null}
        <p className="panel-note">{pretty ? `Formatted best-effort as ${language === "auto" ? detectedLanguage : language}.` : "Raw captured text."} {captureLimitReached ? "This body reached its configured capture cap and may be truncated." : "Entire captured body shown."} Formatted line numbers may differ from original source locations.</p>
        <div ref={containerRef} className="code-preview ctx-code-box">
          {lines.map((line, i) => {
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
        </>
      )}
    </div>
  );
}
