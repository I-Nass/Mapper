/**
 * Session view model (Section 25.5 and 25.6, Phase 4).
 *
 * The interface keeps the session identity and scope values used by tabs,
 * history, reports, and local session restoration. Crawl artifacts are stored separately.
 */

import type { ScopeRecord } from "../core/scope/index.ts";
import type { CaptureCoverage } from "../core/discovery/crawler.ts";

export type ScanKind = "web" | "domain" | "ssh";

export interface SessionView {
  sessionId: string;
  targetUrl: string;
  scanKind?: ScanKind;
  localScopeEnabled: boolean;
  localScopeReason: string | null;
  policyVersion: string;
  addressClass: string;
  startedAt: string;
  /** The PGlite session id, after the scan is saved. */
  dbSessionId?: string | null;
  /** Time the operator turned the switch on. Absent in old stored sessions. */
  localScopeEnabledAt?: string | null;
  parentSessionId?: string | null;
  roleProfileName?: string | null;
  scanLabel?: string | null;
  roleKeywords?: string[];
  captureCoverage?: CaptureCoverage;
  authenticated?: boolean;
  domainSummary?: { domain: string; subdomains: string[]; recordCount: number; completedAt: string } | null;
  sshSummary?: { host: string; port: number; username: string; exitCode: number; collectedAt: string; stdout: string } | null;
}

export interface HistoryRow {
  sessionId: string;
  scanKind: ScanKind;
  startedAt: string;
  targetUrl: string;
  localScope: "Yes" | "No";
  reason: string;
  policyVersion: string;
}

export function scanKindLabel(session: Pick<SessionView, "scanKind" | "roleProfileName"> | null): string {
  if (!session) return "Web crawl";
  if (session.scanKind === "domain") return "Domain recon";
  if (session.scanKind === "ssh") return "SSH inventory";
  if (session.roleProfileName) return `Role sub-scan (${session.roleProfileName})`;
  return "Web crawl";
}

export function sessionFromRecord(
  record: ScopeRecord,
  now: Date = new Date(),
  enabledAt: string | null = null,
): SessionView {
  return {
    sessionId: createSessionId(now),
    targetUrl: record.normalizedUrl ?? record.input,
    localScopeEnabled: record.localScopeEnabled,
    localScopeReason: record.localScopeReason,
    policyVersion: record.policyVersion,
    addressClass: record.addressClass ?? "unknown",
    startedAt: now.toISOString(),
    localScopeEnabledAt: record.localScopeEnabled ? enabledAt : null,
  };
}

let counter = 0;

function createSessionId(now: Date): string {
  counter += 1;
  const stamp = now.getTime().toString(36);
  return `local-${stamp}-${counter}`;
}

/** The chip text. It carries a word, so colour is not the only signal. */
export function scopeChipText(session: SessionView | null): string {
  if (session === null) {
    return "Local scope off";
  }
  return session.localScopeEnabled ? "Local scope on" : "Local scope off";
}

export function scopeChipDetail(session: SessionView | null): string {
  if (session === null || !session.localScopeEnabled) {
    return "Mapper contacts public addresses only.";
  }
  const reason = session.localScopeReason ?? "No reason recorded.";
  return `This session may contact private or loopback addresses. Reason: ${reason}`;
}

export function toHistoryRow(session: SessionView): HistoryRow {
  return {
    sessionId: session.sessionId,
    scanKind: session.scanKind ?? "web",
    startedAt: session.startedAt,
    targetUrl: session.targetUrl,
    localScope: session.localScopeEnabled ? "Yes" : "No",
    reason: session.localScopeEnabled ? (session.localScopeReason ?? "") : "",
    policyVersion: session.policyVersion,
  };
}

/** Newest first. */
export function toHistoryRows(sessions: readonly SessionView[]): HistoryRow[] {
  return [...sessions]
    .sort((left, right) => right.startedAt.localeCompare(left.startedAt))
    .map(toHistoryRow);
}

export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString("en-GB", { hour12: false });
}

const STORAGE_KEY = "mapper.sessions";

export function loadSessions(storage: Pick<Storage, "getItem"> | null): SessionView[] {
  if (storage === null) {
    return [];
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(isSessionView);
  } catch {
    return [];
  }
}

export function saveSessions(storage: Pick<Storage, "setItem"> | null, sessions: readonly SessionView[]): void {
  if (storage === null) {
    return;
  }
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    // A full or blocked storage must not stop a scan.
  }
}

function isSessionView(value: unknown): value is SessionView {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const entry = value as Partial<SessionView>;
  return (
    typeof entry.sessionId === "string" &&
    typeof entry.targetUrl === "string" &&
    typeof entry.localScopeEnabled === "boolean" &&
    typeof entry.policyVersion === "string" &&
    typeof entry.startedAt === "string"
  );
}
