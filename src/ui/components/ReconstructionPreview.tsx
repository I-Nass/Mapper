import { useEffect, useRef } from "react";
import type { ReconMode } from "../../core/visual/bundle.ts";

export interface ReconRenderStatus {
  empty: boolean;
  errors: string[];
}

export interface RuntimeEvidenceEvent {
  kind: "request-attempt" | "navigation-attempt" | "console" | "page-error" | "storage-read" | "storage-write" | "storage-remove" | "storage-clear";
  detail: Record<string, unknown>;
  time: string;
}

const RUNTIME_KINDS: RuntimeEvidenceEvent["kind"][] = ["request-attempt", "navigation-attempt", "console", "page-error", "storage-read", "storage-write", "storage-remove", "storage-clear"];

function runtimeText(value: unknown, limit = 180): string {
  if (typeof value !== "string") return "";
  return value.slice(0, limit)
    .replace(/((?:token|secret|password|authorization|cookie|api[_-]?key)\s*[:=]\s*)[^&\s,;]+/ig, "$1[redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._~+\/-]+=*/ig, "Bearer [redacted]");
}

function normalizeRuntimeEvent(value: unknown): RuntimeEvidenceEvent | null {
  if (typeof value !== "object" || value === null) return null;
  const item = value as Record<string, unknown>;
  const kind = item.kind;
  if (!RUNTIME_KINDS.includes(kind as RuntimeEvidenceEvent["kind"]) || typeof item.time !== "string" || typeof item.detail !== "object" || item.detail === null) return null;
  const detail = item.detail as Record<string, unknown>;
  const safeDetail: Record<string, unknown> = {};
  if (kind === "request-attempt" || kind === "navigation-attempt") {
    if (typeof detail.api === "string") safeDetail.api = runtimeText(detail.api, 40);
    if (typeof detail.method === "string") safeDetail.method = runtimeText(detail.method, 12).toUpperCase();
    if (typeof detail.outcome === "string") safeDetail.outcome = runtimeText(detail.outcome, 60);
    if (typeof detail.target === "object" && detail.target !== null) {
      const target = detail.target as Record<string, unknown>;
      safeDetail.target = {
        ...(typeof target.origin === "string" ? { origin: runtimeText(target.origin, 160) } : {}),
        ...(typeof target.path === "string" ? { path: runtimeText(target.path, 240) } : {}),
        ...(Array.isArray(target.queryKeys) ? { queryKeys: target.queryKeys.slice(0, 10).map((key) => runtimeText(key, 40).match(/token|secret|password|authorization|cookie|api[_-]?key/i) ? "[sensitive key omitted]" : runtimeText(key, 40)) } : {}),
      };
    }
  } else if (kind === "console") {
    safeDetail.level = runtimeText(detail.level, 12);
    safeDetail.message = runtimeText(detail.message);
  } else if (kind === "page-error") {
    safeDetail.message = runtimeText(detail.message);
  } else if (kind === "storage-clear") {
    safeDetail.storage = runtimeText(detail.storage, 24);
  } else {
    safeDetail.storage = runtimeText(detail.storage, 24);
    safeDetail.key = runtimeText(detail.key, 80).match(/token|secret|password|authorization|cookie|api[_-]?key/i) ? "[sensitive key omitted]" : runtimeText(detail.key, 80);
  }
  return { kind: kind as RuntimeEvidenceEvent["kind"], detail: safeDetail, time: item.time.slice(0, 40) };
}

interface ReconstructionPreviewProps {
  /** The full document, already sanitised and policy-tagged by buildReconBundle. */
  document: string;
  mode: ReconMode;
  title: string;
  onRenderStatus?: (status: ReconRenderStatus) => void;
  onRuntimeEvidence?: (event: RuntimeEvidenceEvent) => void;
}

/**
 * A sandboxed preview. "execute" is the only mode that grants allow-scripts,
 * and it never grants allow-same-origin, so the frame keeps a throwaway origin.
 */
export function ReconstructionPreview({ document, mode, title, onRenderStatus, onRuntimeEvidence }: ReconstructionPreviewProps) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const sandbox = mode === "execute" ? "allow-scripts" : "";

  useEffect(() => {
    if (mode !== "execute" || (!onRenderStatus && !onRuntimeEvidence)) return;
    const handler = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; empty?: unknown; errors?: unknown } | null;
      if (event.source !== frameRef.current?.contentWindow) return;
      if (data && data.type === "mapper:recon-status") {
        onRenderStatus?.({
          empty: data.empty === true,
          errors: Array.isArray(data.errors) ? data.errors.map(String) : [],
        });
      }
      if (data && data.type === "mapper:runtime-evidence") {
        const candidate = (data as { event?: unknown }).event;
        const normalized = normalizeRuntimeEvent(candidate);
        if (normalized) onRuntimeEvidence?.(normalized);
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [mode, onRenderStatus, onRuntimeEvidence]);

  return (
    <iframe
      ref={frameRef}
      key={mode}
      className="reconstruction-preview"
      title={title}
      sandbox={sandbox}
      referrerPolicy="no-referrer"
      srcDoc={document}
    />
  );
}
