/**
 * PDF report (Section 25.7, Phase 5).
 *
 * The banner goes at the top of the first page. The scope section follows,
 * then the blocked addresses and the decision rows.
 */

import { renderPdf, type PdfLine } from "./pdf.ts";
import { buildScopeSection, decisionRows } from "./scope.ts";
import type { ReportTemplateOptions } from "./markdown.ts";
import type { ReportInput } from "./types.ts";

function pushWrapped(lines: PdfLine[], text: string, size: number, bold = false, maxChars = 95): void {
  const clean = text.replace(/\r?\n/g, " ").trim();
  if (clean.length <= maxChars) {
    lines.push({ text: clean, size, bold });
    return;
  }
  let remaining = clean;
  while (remaining.length > maxChars) {
    let split = remaining.lastIndexOf(" ", maxChars);
    if (split < Math.floor(maxChars * 0.4)) split = maxChars;
    lines.push({ text: remaining.slice(0, split).trim(), size, bold });
    remaining = remaining.slice(split).trim();
  }
  if (remaining.length > 0) {
    lines.push({ text: remaining, size, bold });
  }
}

export function renderPdfReport(
  input: ReportInput,
  now: Date = new Date(),
  template: ReportTemplateOptions = {},
): Uint8Array {
  const scope = buildScopeSection(input);
  const generatedAt = input.generatedAt ?? now.toISOString();
  const includeScope = template.includeScope !== false;
  const includeDecisions = template.includeDecisions !== false;
  const includeArtifacts = template.includeArtifacts !== false;
  const includeFindings = template.includeFindings !== false;
  const lines: PdfLine[] = [];

  if (scope.banner !== null) {
    lines.push({ text: "Local scope was enabled for this assessment.", size: 12, bold: true, spaceBefore: 10 });
    lines.push({
      text: "Mapper contacted private or loopback addresses. Results describe a host on a local or private network, not a host on the public internet.",
      size: 10,
    });
  }

  const title = template.engagementTitle?.trim() || "Mapper assessment report";
  lines.push({ text: title, size: 18, bold: true, spaceBefore: scope.banner === null ? 0 : 16 });
  if (template.organization?.trim()) lines.push({ text: `Organization ${template.organization.trim()}`, size: 11 });
  if (template.assessor?.trim()) lines.push({ text: `Assessor ${template.assessor.trim()}`, size: 11 });
  lines.push({ text: `Target ${input.target.url}`, size: 11 });
  lines.push({ text: `Scan type ${input.session.scanKind ?? "web"}`, size: 11 });
  lines.push({ text: `Session started ${input.session.startedAt}`, size: 11 });
  lines.push({ text: `Status ${input.session.status ?? "recorded"}`, size: 11 });
  if (input.session.roleProfileName) lines.push({ text: `Role sub-scan ${input.session.roleProfileName}; parent ${input.session.parentSessionId ?? "not recorded"}`, size: 10 });
  lines.push({ text: `Report generated ${generatedAt}`, size: 11 });

  if (template.executiveSummary?.trim()) {
    lines.push({ text: "Executive summary", size: 14, bold: true, spaceBefore: 18 });
    pushWrapped(lines, template.executiveSummary.trim(), 10);
  }

  if (input.coverage) {
    lines.push({ text: "Capture coverage", size: 14, bold: true, spaceBefore: 18 });
    lines.push({ text: `Attempted ${input.coverage.attempted}; fetched ${input.coverage.fetched}; failed or blocked ${input.coverage.failed}; skipped ${input.coverage.skipped}; capped ${input.coverage.capped}; cancelled ${input.coverage.cancelled ? "yes" : "no"}.`, size: 10 });
    for (const reason of input.coverage.reasons) pushWrapped(lines, reason, 10);
  }

  if (includeScope) {
    lines.push({ text: "Assessment scope", size: 14, bold: true, spaceBefore: 18 });
    for (const row of scope.rows) {
      pushWrapped(lines, `${row.label}: ${row.value}`, 10);
    }

    lines.push({ text: "Blocked addresses", size: 14, bold: true, spaceBefore: 18 });
    if (scope.blocked.length === 0) {
      lines.push({ text: "No blocked address in this session.", size: 10 });
    } else {
      for (const row of scope.blocked) {
        pushWrapped(lines, `${row.url} (${row.addressClass}) - ${row.reason}`, 10);
      }
    }
  }

  if (includeDecisions) {
    lines.push({ text: "Scope decisions", size: 14, bold: true, spaceBefore: 18 });
    const decisions = input.decisions ?? [];
    if (decisions.length === 0) {
      lines.push({ text: "No decision recorded.", size: 10 });
    } else {
      for (const row of decisionRows(decisions)) {
        const addresses = row[4] === "" ? "" : ` [${row[4]}]`;
        pushWrapped(lines, `${row[0]} ${row[1]} - ${row[2]}${addresses}`, 9);
      }
    }
  }

  if (input.artifacts !== undefined) {
    if (input.artifacts.domainSummary) {
      const ds = input.artifacts.domainSummary;
      lines.push({ text: `Domain Recon (${ds.domain})`, size: 14, bold: true, spaceBefore: 18 });
      lines.push({ text: `Completed ${ds.completedAt} · ${ds.subdomains.length} candidate subdomain(s) · ${ds.recordCount} DNS/CT record(s)`, size: 10 });
      for (const sub of ds.subdomains.slice(0, 80)) {
        lines.push({ text: `- ${sub}`, size: 9 });
      }
    }

    if (input.artifacts.sshSummary) {
      const ssh = input.artifacts.sshSummary;
      lines.push({ text: `SSH Server Inventory (${ssh.username}@${ssh.host}:${ssh.port})`, size: 14, bold: true, spaceBefore: 18 });
      lines.push({ text: `Collected ${ssh.collectedAt} · exit code ${ssh.exitCode}`, size: 10 });
      for (const rawLine of ssh.stdout.split(/\r?\n/).slice(0, 120)) {
        if (rawLine.trim()) pushWrapped(lines, rawLine, 8);
      }
    }

    if (includeArtifacts) {
      if (input.artifacts.tls || input.artifacts.headerGrade) {
        lines.push({ text: "TLS & Security Header Posture", size: 14, bold: true, spaceBefore: 18 });
        if (input.artifacts.headerGrade) lines.push({ text: `Security header grade: ${input.artifacts.headerGrade}`, size: 10 });
        if (input.artifacts.tls) {
          pushWrapped(
            lines,
            `TLS: ${input.artifacts.tls.protocol ?? "—"} · ${input.artifacts.tls.cipher ?? "—"} · Issuer: ${input.artifacts.tls.issuer ?? "—"} · Valid until: ${input.artifacts.tls.validTo ?? "—"}`,
            9,
          );
        }
      }

      lines.push({ text: `Discovered routes (${input.artifacts.routes.length})`, size: 14, bold: true, spaceBefore: 18 });
      if (input.artifacts.routes.length === 0) {
        lines.push({ text: "No route recorded.", size: 10 });
      } else {
        for (const route of input.artifacts.routes) {
          pushWrapped(lines, `${route.path} (${route.confidence}, ${route.observed ? "observed" : "inferred"}${route.source ? `, ${route.source}` : ""})`, 9);
        }
      }

      lines.push({ text: `Resources (${input.artifacts.resources.length})`, size: 14, bold: true, spaceBefore: 18 });
      if (input.artifacts.resources.length === 0) lines.push({ text: "No resource recorded.", size: 10 });
      else for (const resource of input.artifacts.resources) {
        pushWrapped(
          lines,
          `${resource.kind}: ${resource.url}${resource.bytes === undefined || resource.bytes === null ? "" : ` (${resource.bytes} bytes)`}${resource.sha256 ? ` [${resource.sha256.slice(0, 10)}]` : ""}`,
          9,
        );
      }

      lines.push({ text: `Endpoints (${input.artifacts.endpoints?.length ?? 0})`, size: 14, bold: true, spaceBefore: 18 });
      if (!input.artifacts.endpoints?.length) lines.push({ text: "No endpoint recorded.", size: 10 });
      else for (const endpoint of input.artifacts.endpoints) {
        const fields = [...(endpoint.parameters ?? []).map((item) => `${item.name} ${item.location} (inferred)`), ...(endpoint.requestBody?.fields ?? []).map((field) => `${field} body (inferred)`), ...(endpoint.formBehavior?.fields ?? []).map((field) => `${field.name || field.type} ${field.type} (observed)`)];
        pushWrapped(lines, `${endpoint.method} ${endpoint.url} (${endpoint.kind}) — fields: ${fields.join(", ") || "none inferred"} — ${endpoint.sourceUrl ?? "source unavailable"}`, 9);
      }
      lines.push({ text: "Endpoint fields are static inferences or observed form metadata, not server-validated schemas.", size: 8 });

      if (input.artifacts.sourceMaps && input.artifacts.sourceMaps.length > 0) {
        lines.push({ text: `Unpacked source maps (${input.artifacts.sourceMaps.length})`, size: 14, bold: true, spaceBefore: 18 });
        for (const sm of input.artifacts.sourceMaps) {
          pushWrapped(lines, `${sm.mapUrl} — ${sm.sourcesCount} files, ${sm.componentsCount} components, ${sm.routesCount} route candidates`, 9);
        }
      }

      if (input.artifacts.trackers && input.artifacts.trackers.length > 0) {
        lines.push({ text: `Third-party trackers (${input.artifacts.trackers.length})`, size: 14, bold: true, spaceBefore: 18 });
        for (const tracker of input.artifacts.trackers) {
          pushWrapped(lines, `${tracker.name} (${tracker.category})${tracker.sourceUrl ? ` — ${tracker.sourceUrl}` : ""}`, 9);
        }
      }

      lines.push({ text: `Service-worker registration clues (${input.artifacts.serviceWorkers?.length ?? 0})`, size: 14, bold: true, spaceBefore: 18 });
      if (!input.artifacts.serviceWorkers?.length) lines.push({ text: "No static service-worker registration clue recorded.", size: 10 });
      else for (const worker of input.artifacts.serviceWorkers) pushWrapped(lines, `${worker.targetUrl ?? worker.scriptUrl}; scope ${worker.scope ?? "browser default"}; source ${worker.sourceUrl}; ${worker.confidence}`, 9);

      lines.push({ text: `Cookie attributes (${input.artifacts.cookieAttributes?.length ?? 0})`, size: 14, bold: true, spaceBefore: 18 });
      if (!input.artifacts.cookieAttributes?.length) lines.push({ text: "No cookie attribute observation recorded.", size: 10 });
      else for (const cookie of input.artifacts.cookieAttributes) pushWrapped(lines, `${cookie.route} ${cookie.name}; Secure ${cookie.secure ? "yes" : "no"}; HttpOnly ${cookie.httpOnly ? "yes" : "no"}; SameSite ${cookie.sameSite ?? "not set"}; Path ${cookie.path ?? "—"}; Domain ${cookie.domain ?? "—"}. Value excluded.`, 9);

      if (input.artifacts.clientHintObservation) {
        lines.push({ text: "Client request headers", size: 14, bold: true, spaceBefore: 18 });
        pushWrapped(lines, `User-Agent: ${input.artifacts.clientHintObservation.userAgent}`, 9);
        pushWrapped(lines, `Accept: ${input.artifacts.clientHintObservation.accept}`, 9);
        pushWrapped(lines, `Sec-CH: ${input.artifacts.clientHintObservation.clientHintsSent.map((header) => `${header.name}: ${header.value}`).join(", ") || "none"}`, 9);
        pushWrapped(lines, input.artifacts.clientHintObservation.note, 9);
      }

      lines.push({ text: `Technology (${input.artifacts.technologies.length})`, size: 14, bold: true, spaceBefore: 18 });
      if (input.artifacts.technologies.length === 0) {
        lines.push({ text: "No technology recorded.", size: 10 });
      } else {
        for (const technology of input.artifacts.technologies) {
          pushWrapped(lines, `${technology.name} - ${(technology.evidence ?? []).join(", ")}`, 9);
        }
      }
    }

    if (includeFindings) {
      lines.push({ text: `Findings (${input.artifacts.findings.length})`, size: 14, bold: true, spaceBefore: 18 });
      if (input.artifacts.findings.length === 0) {
        lines.push({ text: "No finding recorded.", size: 10 });
      } else {
        for (const finding of input.artifacts.findings) {
          const statusPart = finding.status ? ` [${finding.status}]` : "";
          const confPart = typeof finding.confidenceScore === "number" ? ` (${finding.confidenceScore}%)` : "";
          pushWrapped(lines, `[${finding.severity.toUpperCase()}] ${finding.title} (${finding.category})${statusPart}${confPart}`, 10, true);
          if (finding.detail) pushWrapped(lines, `  Detail: ${finding.detail}`, 9);
          if (finding.sourceUrl) {
            pushWrapped(lines, `  Location: ${finding.sourceUrl}${finding.line ? `:${finding.line}` : ""}`, 9);
          }
          if (finding.evidence) {
            const ev = template.redactionProfile === "strict" && finding.redacted ? "[REDACTED-STRICT]" : finding.evidence;
            pushWrapped(lines, `  Evidence: ${ev}`, 9);
          }
          if (finding.note && finding.note.trim() !== "") {
            pushWrapped(lines, `  Analyst note: ${finding.note.trim()}`, 9);
          }
        }
      }

      if (input.artifacts.indicators && input.artifacts.indicators.length > 0) {
        lines.push({ text: `Vulnerability & Susceptibility Indicators (${input.artifacts.indicators.length})`, size: 14, bold: true, spaceBefore: 18 });
        for (const ind of input.artifacts.indicators) {
          pushWrapped(lines, `[${ind.severity.toUpperCase()} · ${ind.confidence} · ${ind.cwe}] ${ind.title}`, 10, true);
          if (ind.sourceUrl) pushWrapped(lines, `  Location: ${ind.sourceUrl}${ind.line ? `:${ind.line}` : ""}`, 9);
          if (ind.evidence) pushWrapped(lines, `  Evidence: ${ind.evidence}`, 9);
          if (ind.remediation) pushWrapped(lines, `  Verify / Remediate: ${ind.remediation}`, 9);
        }
      }

      lines.push({ text: `Evidence annotations (${input.artifacts.annotations?.length ?? 0})`, size: 14, bold: true, spaceBefore: 18 });
      if (!input.artifacts.annotations?.length) lines.push({ text: "No analyst annotations recorded.", size: 10 });
      else for (const annotation of input.artifacts.annotations) pushWrapped(lines, `${annotation.evidenceId}: ${annotation.note}`, 9);
    }
  }

  lines.push({ text: `Policy version ${scope.policyVersion}.`, size: 10, spaceBefore: 18 });

  return renderPdf(lines);
}
