/**
 * Session to report adapter (Section 25.7, Phase 5).
 *
 * The renderer keeps the scope values of each session. The decision rows come
 * from the session evidence table, which the database layer fills in a later
 * phase. Until then the report states that no decision is recorded.
 */

import type { ReportArtifacts, ReportInput } from "../core/report/index.ts";
import type { ScopeDecisionRow, SessionArtifacts } from "../core/db/index.ts";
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

export function artifactsFromStored(stored: SessionArtifacts): ReportArtifacts {
  return {
    routes: stored.routes.map((route) => ({
      path: route.path,
      observed: route.observed,
      confidence: route.confidence,
      source: route.source,
    })),
    resources: stored.resources.map((resource) => ({
      url: resource.url,
      kind: resource.kind,
      bytes: resource.bytes,
      sha256: resource.sha256,
    })),
    technologies: [],
    findings: stored.findings.map((finding) => ({
      category: finding.category,
      severity: finding.severity,
      title: finding.title,
      evidence: finding.evidence,
      redacted: finding.redacted,
    })),
    reconstructions: [],
  };
}

/** Build a report input from the database rows of one stored session. */
export function reportInputFromDatabase(
  session: SessionView,
  stored: { decisions: readonly ScopeDecisionRow[]; artifacts: SessionArtifacts },
): ReportInput {
  return {
    ...reportInputFromSession(session),
    decisions: stored.decisions.map((decision) => ({
      url: decision.url,
      host: decision.host,
      decision: decision.decision,
      reason: decision.reason,
      addressClass: decision.address_class,
      addresses: decision.addresses,
      evaluatedAt:
        decision.evaluated_at instanceof Date
          ? decision.evaluated_at.toISOString()
          : String(decision.evaluated_at),
    })),
    artifacts: artifactsFromStored(stored.artifacts),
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
