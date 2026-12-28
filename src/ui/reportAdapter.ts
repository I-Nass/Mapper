/**
 * Session to report adapter (Section 25.7, Phase 5).
 *
 * Session reports use the stored database decisions and artifacts when they
 * have loaded. Technology detections and visual reconstruction previews are
 * not yet persisted as report artifacts, so those collections remain empty.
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
      roleProfileName: session.roleProfileName ?? null,
      parentSessionId: session.parentSessionId ?? null,
    },
    scope: {
      enabled: session.localScopeEnabled,
      reason: session.localScopeReason,
      enabledAt: session.localScopeEnabledAt ?? null,
      policyVersion: session.policyVersion,
    },
    decisions: [],
    ...(session.captureCoverage ? { coverage: session.captureCoverage } : {}),
  };
}

export function artifactsFromStored(stored: SessionArtifacts, annotations: readonly { evidence_id: string; note: string; updated_at: string | Date }[] = []): ReportArtifacts {
  return {
    annotations: annotations.map((entry) => ({ evidenceId: entry.evidence_id, note: entry.note, updatedAt: entry.updated_at instanceof Date ? entry.updated_at.toISOString() : String(entry.updated_at) })),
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
    endpoints: stored.endpoints.map((endpoint) => ({
      url: endpoint.url,
      method: endpoint.method,
      kind: endpoint.kind,
      sourceUrl: endpoint.sourceUrl,
      evidence: endpoint.evidence,
      parameters: endpoint.parameters,
      requestBody: endpoint.requestBody,
      formBehavior: endpoint.formBehavior ? { fields: endpoint.formBehavior.fields.map(({ name, type }) => ({ name, type })), confidence: "observed" as const } : undefined,
    })),
    serviceWorkers: stored.serviceWorkers.map((worker) => ({ scriptUrl: worker.scriptUrl, targetUrl: worker.targetUrl, scope: worker.scope, sourceUrl: worker.sourceUrl, confidence: worker.confidence })),
    cookieAttributes: stored.cookieAttributes.map((cookie) => ({ route: cookie.route, name: cookie.name, domain: cookie.domain, path: cookie.path, sameSite: cookie.sameSite, secure: cookie.secure, httpOnly: cookie.httpOnly, partitioned: cookie.partitioned, valueStored: false })),
    clientHintObservation: stored.clientHintObservation,
    trackers: stored.trackers.map((tracker) => ({
      name: tracker.name,
      category: tracker.category,
      sourceUrl: tracker.sourceUrl,
      evidence: tracker.evidence,
      line: tracker.line,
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
  stored: { decisions: readonly ScopeDecisionRow[]; artifacts: SessionArtifacts; annotations?: readonly { evidence_id: string; note: string; updated_at: string | Date }[] },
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
    artifacts: artifactsFromStored(stored.artifacts, stored.annotations ?? []),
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
