import { buildScopeSection, SCOPE_BANNER_TEXT } from "./scope.ts";
import type { ReportInput } from "./types.ts";

export interface ReportTemplateOptions {
  engagementTitle?: string;
  organization?: string;
  logoUrl?: string;
  assessor?: string;
  executiveSummary?: string;
  redactionProfile?: "strict" | "partial";
  includeScope?: boolean;
  includeDecisions?: boolean;
  includeArtifacts?: boolean;
  includeFindings?: boolean;
}

/** Render a customizable Markdown reconnaissance report. */
export function renderMarkdownReport(input: ReportInput, template: ReportTemplateOptions = {}): string {
  const title = template.engagementTitle?.trim() || `Mapper Reconnaissance Report — ${input.target.url}`;
  const includeScope = template.includeScope !== false;
  const includeDecisions = template.includeDecisions !== false;
  const includeArtifacts = template.includeArtifacts !== false;
  const includeFindings = template.includeFindings !== false;

  const scope = buildScopeSection(input);
  const lines: string[] = [`# ${title}`, ""];

  if (template.logoUrl?.trim()) {
    lines.push(`![Organization Logo](${template.logoUrl.trim()})`, "");
  }
  if (template.organization?.trim()) {
    lines.push(`- **Organization:** ${template.organization.trim()}`);
  }
  if (scope.banner) {
    lines.push(`> **WARNING:** ${SCOPE_BANNER_TEXT}`, "");
  }

  lines.push(`- **Target:** ${input.target.url}`);
  lines.push(`- **Started:** ${input.session.startedAt}`);
  if (input.session.roleProfileName) lines.push(`- **Role sub-scan:** ${input.session.roleProfileName} (parent ${input.session.parentSessionId ?? "not recorded"})`);
  if (input.coverage) lines.push(`- **Capture coverage:** ${input.coverage.fetched} fetched / ${input.coverage.attempted} attempted; ${input.coverage.failed} failed or blocked; ${input.coverage.capped} capped; cancelled: ${input.coverage.cancelled ? "yes" : "no"}`);
  if (template.assessor?.trim()) {
    lines.push(`- **Assessor:** ${template.assessor.trim()}`);
  }
  lines.push("");
  if (input.coverage?.reasons.length) lines.push("## Capture limitations", "", ...input.coverage.reasons.map((reason) => `- ${reason}`), "");

  if (template.executiveSummary?.trim()) {
    lines.push("## Executive Summary", "", template.executiveSummary.trim(), "");
  }

  if (includeScope) {
    lines.push("## Assessment Scope", "");
    for (const row of scope.rows) {
      lines.push(`- **${row.label}:** ${row.value}`);
    }
    lines.push("");
  }

  const decisions = input.decisions ?? [];
  if (includeDecisions && decisions.length > 0) {
    lines.push("## Scope Decisions", "", "| Decision | URL | Class | Reason |", "|---|---|---|---|");
    for (const d of decisions.slice(0, 100)) {
      lines.push(`| ${d.decision} | ${d.url} | ${d.addressClass ?? "—"} | ${d.reason} |`);
    }
    lines.push("");
  }

  const artifacts = input.artifacts;
  if (includeArtifacts && artifacts !== undefined) {
    lines.push(
      "## Discovered Artifacts",
      "",
      `- **Routes:** ${artifacts.routes.length}`,
      `- **Resources:** ${artifacts.resources.length}`,
      `- **Endpoints:** ${artifacts.endpoints?.length ?? 0}`,
      `- **Third-party integrations:** ${artifacts.trackers?.length ?? 0}`,
      `- **Technologies:** ${artifacts.technologies.map((t) => t.name).join(", ") || "none"}`,
      "",
    );
    if (artifacts.endpoints?.length) {
      lines.push("### Endpoints", "", "| Method | Endpoint | Kind | Inferred/observed fields | Source |", "|---|---|---|---|---|");
      for (const endpoint of artifacts.endpoints) {
        const fields = [...(endpoint.parameters ?? []).map((item) => `${item.name} (${item.location}, inferred)`), ...(endpoint.requestBody?.fields ?? []).map((field) => `${field} (body, inferred)`), ...(endpoint.formBehavior?.fields ?? []).map((field) => `${field.name || field.type} (${field.type}, observed)`)].join(", ") || "—";
        lines.push(`| ${endpoint.method} | ${endpoint.url} | ${endpoint.kind} | ${fields} | ${endpoint.sourceUrl ?? "—"} |`);
      }
      lines.push("");
    }
    if (artifacts.resources.length) {
      lines.push("### Resources", "", "| Type | URL |", "|---|---|");
      for (const resource of artifacts.resources) lines.push(`| ${resource.kind} | ${resource.url} |`);
      lines.push("");
    }
    if (artifacts.serviceWorkers?.length) {
      lines.push("### Service-worker registration clues", "", "| Script | Scope | Source | Confidence |", "|---|---|---|---|");
      for (const worker of artifacts.serviceWorkers) lines.push(`| ${worker.targetUrl ?? worker.scriptUrl} | ${worker.scope ?? "browser default"} | ${worker.sourceUrl} | ${worker.confidence} |`);
      lines.push("", "These are static source clues; workers were not executed and caches were not inspected.", "");
    }
    if (artifacts.cookieAttributes?.length) {
      lines.push("### Cookie attributes", "", "| Route | Name | Secure | HttpOnly | SameSite | Path / Domain |", "|---|---|---|---|---|---|");
      for (const cookie of artifacts.cookieAttributes) lines.push(`| ${cookie.route} | ${cookie.name} | ${cookie.secure ? "yes" : "no"} | ${cookie.httpOnly ? "yes" : "no"} | ${cookie.sameSite ?? "not set"} | ${cookie.path ?? "—"} / ${cookie.domain ?? "—"} |`);
      lines.push("", "Cookie values are excluded.", "");
    }
    if (artifacts.clientHintObservation) {
      lines.push("### Client request headers", "", `- **User-Agent:** ${artifacts.clientHintObservation.userAgent}`, `- **Accept:** ${artifacts.clientHintObservation.accept}`, `- **Sec-CH headers:** ${artifacts.clientHintObservation.clientHintsSent.map((header) => `${header.name}: ${header.value}`).join(", ") || "none"}`, `- ${artifacts.clientHintObservation.note}`, "");
    }
    if (artifacts.trackers?.length) {
      lines.push("### Third-party integrations", "", "| Name | Category | Source |", "|---|---|---|");
      for (const tracker of artifacts.trackers) lines.push(`| ${tracker.name} | ${tracker.category} | ${tracker.sourceUrl ?? "—"} |`);
      lines.push("");
    }
    if (artifacts.annotations?.length) {
      lines.push("### Evidence annotations", "");
      for (const annotation of artifacts.annotations) lines.push(`- **${annotation.evidenceId}:** ${annotation.note}`);
      lines.push("");
    }
  }

  if (includeFindings && artifacts !== undefined) {
    lines.push(`## Findings (${artifacts.findings.length})`, "");
    if (artifacts.findings.length === 0) {
      lines.push("No exposure findings recorded.", "");
    } else {
      for (const f of artifacts.findings) {
        const ev =
          f.evidence && template.redactionProfile === "strict" && f.redacted
            ? "[REDACTED-STRICT]"
            : f.evidence;
        lines.push(`- **[${f.severity.toUpperCase()}] ${f.title}** (${f.category})${ev ? ` — \`${ev}\`` : ""}`);
        if (typeof (f as { note?: string | null }).note === "string" && (f as { note?: string | null }).note!.trim() !== "") {
          lines.push(`  - *Analyst note:* ${(f as { note?: string | null }).note!.trim()}`);
        }
      }
      lines.push("");
    }
  }

  return lines.join("\n");
}
