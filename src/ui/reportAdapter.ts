/**
 * Session to report adapter (Section 25.7, Phase 5).
 *
 * The renderer keeps the scope values of each session. The decision rows come
 * from the session evidence table, which the database layer fills in a later
 * phase. Until then the report states that no decision is recorded.
 */

import type { ReportInput } from "../core/report/index.ts";
import type { SessionView } from "./session.ts";

export function reportInputFromSession(session: SessionView): ReportInput {
  return {
    target: { url: session.targetUrl },
    session: {
      sessionId: session.sessionId,
      status: "recorded",
      startedAt: session.startedAt,
    },
    scope: {
      enabled: session.localScopeEnabled,
      reason: session.localScopeReason,
      enabledAt: session.localScopeEnabledAt ?? null,
      policyVersion: session.policyVersion,
    },
    decisions: [],
  };
}

/** A file name that is safe on Windows, macOS and Linux. */
export function reportFileName(session: SessionView, extension: string): string {
  let host = session.targetUrl;
  try {
    host = new URL(session.targetUrl).host;
  } catch {
    // Keep the raw text when the URL is not readable.
  }
  const safeHost = host.replace(/[^a-z0-9.-]+/gi, "-").replace(/^-+|-+$/g, "");
  const safeTime = session.startedAt.replace(/[^0-9]/g, "").slice(0, 14);
  return `mapper-report-${safeHost || "target"}-${safeTime}.${extension}`;
}
