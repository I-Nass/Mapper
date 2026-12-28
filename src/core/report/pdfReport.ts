/**
 * PDF report (Section 25.7, Phase 5).
 *
 * The banner goes at the top of the first page. The scope section follows,
 * then the blocked addresses and the decision rows.
 */

import { renderPdf, type PdfLine } from "./pdf.ts";
import { buildScopeSection, decisionRows } from "./scope.ts";
import type { ReportInput } from "./types.ts";

export function renderPdfReport(input: ReportInput, now: Date = new Date()): Uint8Array {
  const scope = buildScopeSection(input);
  const generatedAt = input.generatedAt ?? now.toISOString();
  const lines: PdfLine[] = [];

  if (scope.banner !== null) {
    lines.push({ text: "Local scope was enabled for this assessment.", size: 12, bold: true, spaceBefore: 10 });
    lines.push({
      text: "Mapper contacted private or loopback addresses. Results describe a host on a local or private network, not a host on the public internet.",
      size: 10,
    });
  }

  lines.push({ text: "Mapper assessment report", size: 18, bold: true, spaceBefore: scope.banner === null ? 0 : 16 });
  lines.push({ text: `Target ${input.target.url}`, size: 11 });
  lines.push({ text: `Session started ${input.session.startedAt}`, size: 11 });
  lines.push({ text: `Status ${input.session.status ?? "recorded"}`, size: 11 });
  if (input.session.roleProfileName) lines.push({ text: `Role sub-scan ${input.session.roleProfileName}; parent ${input.session.parentSessionId ?? "not recorded"}`, size: 10 });
  lines.push({ text: `Report generated ${generatedAt}`, size: 11 });
  if (input.coverage) {
    lines.push({ text: "Capture coverage", size: 14, bold: true, spaceBefore: 18 });
    lines.push({ text: `Attempted ${input.coverage.attempted}; fetched ${input.coverage.fetched}; failed or blocked ${input.coverage.failed}; skipped ${input.coverage.skipped}; capped ${input.coverage.capped}; cancelled ${input.coverage.cancelled ? "yes" : "no"}.`, size: 10 });
    for (const reason of input.coverage.reasons) lines.push({ text: reason, size: 10 });
  }

  lines.push({ text: "Assessment scope", size: 14, bold: true, spaceBefore: 18 });
  for (const row of scope.rows) {
    lines.push({ text: `${row.label}: ${row.value}`, size: 11 });
  }

  lines.push({ text: "Blocked addresses", size: 14, bold: true, spaceBefore: 18 });
  if (scope.blocked.length === 0) {
    lines.push({ text: "No blocked address in this session.", size: 11 });
  } else {
    for (const row of scope.blocked) {
      lines.push({ text: `${row.url} (${row.addressClass}) - ${row.reason}`, size: 11 });
    }
  }

  lines.push({ text: "Scope decisions", size: 14, bold: true, spaceBefore: 18 });
  const decisions = input.decisions ?? [];
  if (decisions.length === 0) {
    lines.push({ text: "No decision recorded.", size: 11 });
  } else {
    for (const row of decisionRows(decisions)) {
      const addresses = row[4] === "" ? "" : ` [${row[4]}]`;
      lines.push({ text: `${row[0]} ${row[1]} - ${row[2]}${addresses}`, size: 10 });
    }
  }

  if (input.artifacts !== undefined) {
    lines.push({ text: "Discovered routes", size: 14, bold: true, spaceBefore: 18 });
    if (input.artifacts.routes.length === 0) {
      lines.push({ text: "No route recorded.", size: 11 });
    } else {
      for (const route of input.artifacts.routes) {
        lines.push({ text: `${route.path} (${route.confidence}, ${route.observed ? "observed" : "inferred"})`, size: 10 });
      }
    }

    lines.push({ text: `Resources (${input.artifacts.resources.length})`, size: 14, bold: true, spaceBefore: 18 });
    if (input.artifacts.resources.length === 0) lines.push({ text: "No resource recorded.", size: 10 });
    else for (const resource of input.artifacts.resources) lines.push({ text: `${resource.kind}: ${resource.url}${resource.bytes === undefined || resource.bytes === null ? "" : ` (${resource.bytes} bytes)`}`, size: 9 });

    lines.push({ text: `Endpoints (${input.artifacts.endpoints?.length ?? 0})`, size: 14, bold: true, spaceBefore: 18 });
    if (!input.artifacts.endpoints?.length) lines.push({ text: "No endpoint recorded.", size: 10 });
    else for (const endpoint of input.artifacts.endpoints) {
      const fields = [...(endpoint.parameters ?? []).map((item) => `${item.name} ${item.location} (inferred)`), ...(endpoint.requestBody?.fields ?? []).map((field) => `${field} body (inferred)`), ...(endpoint.formBehavior?.fields ?? []).map((field) => `${field.name || field.type} ${field.type} (observed)`)];
      lines.push({ text: `${endpoint.method} ${endpoint.url} (${endpoint.kind}) — fields: ${fields.join(", ") || "none inferred"} — ${endpoint.sourceUrl ?? "source unavailable"}`, size: 9 });
    }
    lines.push({ text: "Endpoint fields are static inferences or observed form metadata, not server-validated schemas.", size: 8 });

    lines.push({ text: `Service-worker registration clues (${input.artifacts.serviceWorkers?.length ?? 0})`, size: 14, bold: true, spaceBefore: 18 });
    if (!input.artifacts.serviceWorkers?.length) lines.push({ text: "No static service-worker registration clue recorded.", size: 10 });
    else for (const worker of input.artifacts.serviceWorkers) lines.push({ text: `${worker.targetUrl ?? worker.scriptUrl}; scope ${worker.scope ?? "browser default"}; source ${worker.sourceUrl}; ${worker.confidence}`, size: 9 });

    lines.push({ text: `Cookie attributes (${input.artifacts.cookieAttributes?.length ?? 0})`, size: 14, bold: true, spaceBefore: 18 });
    if (!input.artifacts.cookieAttributes?.length) lines.push({ text: "No cookie attribute observation recorded.", size: 10 });
    else for (const cookie of input.artifacts.cookieAttributes) lines.push({ text: `${cookie.route} ${cookie.name}; Secure ${cookie.secure ? "yes" : "no"}; HttpOnly ${cookie.httpOnly ? "yes" : "no"}; SameSite ${cookie.sameSite ?? "not set"}; Path ${cookie.path ?? "—"}; Domain ${cookie.domain ?? "—"}. Value excluded.`, size: 9 });

    if (input.artifacts.clientHintObservation) {
      lines.push({ text: "Client request headers", size: 14, bold: true, spaceBefore: 18 });
      lines.push({ text: `User-Agent: ${input.artifacts.clientHintObservation.userAgent}`, size: 9 });
      lines.push({ text: `Accept: ${input.artifacts.clientHintObservation.accept}`, size: 9 });
      lines.push({ text: `Sec-CH: ${input.artifacts.clientHintObservation.clientHintsSent.map((header) => `${header.name}: ${header.value}`).join(", ") || "none"}`, size: 9 });
      lines.push({ text: input.artifacts.clientHintObservation.note, size: 9 });
    }

    lines.push({ text: "Technology", size: 14, bold: true, spaceBefore: 18 });
    if (input.artifacts.technologies.length === 0) {
      lines.push({ text: "No technology recorded.", size: 11 });
    } else {
      for (const technology of input.artifacts.technologies) {
        lines.push({ text: `${technology.name} - ${(technology.evidence ?? []).join(", ")}`, size: 10 });
      }
    }

    lines.push({ text: "Findings", size: 14, bold: true, spaceBefore: 18 });
    if (input.artifacts.findings.length === 0) {
      lines.push({ text: "No finding recorded.", size: 11 });
    } else {
      for (const finding of input.artifacts.findings) {
        lines.push({ text: `${finding.severity} ${finding.title} (${finding.category})`, size: 10 });
      }
    }
    lines.push({ text: "Evidence annotations", size: 14, bold: true, spaceBefore: 18 });
    if (!input.artifacts.annotations?.length) lines.push({ text: "No analyst annotations recorded.", size: 10 });
    else for (const annotation of input.artifacts.annotations) lines.push({ text: `${annotation.evidenceId}: ${annotation.note}`, size: 10 });
  }

  lines.push({ text: `Policy version ${scope.policyVersion}.`, size: 10, spaceBefore: 18 });

  return renderPdf(lines);
}
