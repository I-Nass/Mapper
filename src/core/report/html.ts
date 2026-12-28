/**
 * HTML report (Section 25.7, Phase 5).
 *
 * The banner comes before the first finding. The scope section lists the
 * switch, the reason, the time, the contacted classes, the blocks and the
 * policy version.
 */

import { buildScopeSection, decisionRows } from "./scope.ts";
import type { ReportInput } from "./types.ts";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function cell(value: string): string {
  return `<td>${escapeHtml(value)}</td>`;
}

export function renderHtmlReport(input: ReportInput, now: Date = new Date()): string {
  const scope = buildScopeSection(input);
  const generatedAt = input.generatedAt ?? now.toISOString();
  const decisions = input.decisions ?? [];

  const banner =
    scope.banner === null
      ? ""
      : `      <div class="banner" role="note">\n        <strong>Local scope was enabled for this assessment.</strong>\n        <p>${escapeHtml(scope.banner.replace("Local scope was enabled for this assessment. ", ""))}</p>\n      </div>\n`;

  const scopeRows = scope.rows
    .map((row) => `          <tr><th scope="row">${escapeHtml(row.label)}</th>${cell(row.value)}</tr>`)
    .join("\n");

  const blockedRows =
    scope.blocked.length === 0
      ? `          <tr><td colspan="4">No blocked address in this session.</td></tr>`
      : scope.blocked
          .map(
            (row) =>
              `          <tr>${cell(row.url)}${cell(row.host)}${cell(row.addressClass)}${cell(row.reason)}</tr>`,
          )
          .join("\n");

  const decisionRowsHtml =
    decisions.length === 0
      ? `          <tr><td colspan="5">No decision recorded.</td></tr>`
      : decisionRows(decisions)
          .map((row) => `          <tr>${row.map(cell).join("")}</tr>`)
          .join("\n");

  const artifacts = input.artifacts;
  const routeRowsHtml =
    artifacts === undefined || artifacts.routes.length === 0
      ? `          <tr><td colspan="3">No route recorded.</td></tr>`
      : artifacts.routes
          .map((route) => `          <tr>${cell(route.path)}${cell(route.confidence)}${cell(route.observed ? "observed" : "inferred")}</tr>`)
          .join("\n");
  const resourceRowsHtml =
    artifacts === undefined || artifacts.resources.length === 0
      ? `          <tr><td colspan="3">No resource recorded.</td></tr>`
      : artifacts.resources
          .map((resource) => `          <tr>${cell(resource.url)}${cell(resource.kind)}${cell(resource.bytes === undefined || resource.bytes === null ? "" : String(resource.bytes))}</tr>`)
          .join("\n");
  const endpointRowsHtml = artifacts === undefined || (artifacts.endpoints?.length ?? 0) === 0
    ? `          <tr><td colspan="5">No endpoint recorded.</td></tr>`
    : artifacts.endpoints!.map((endpoint) => {
      const fields = [...(endpoint.parameters ?? []).map((item) => `${item.name} (${item.location}, inferred)`), ...(endpoint.requestBody?.fields ?? []).map((field) => `${field} (body, inferred)`), ...(endpoint.formBehavior?.fields ?? []).map((field) => `${field.name || field.type} (${field.type}, observed)`)];
      return `          <tr>${cell(endpoint.method)}${cell(endpoint.url)}${cell(endpoint.kind)}${cell(fields.join(", ") || "—")}${cell(endpoint.sourceUrl ?? "")}</tr>`;
    }).join("\n");
  const trackerRowsHtml = artifacts === undefined || (artifacts.trackers?.length ?? 0) === 0
    ? `          <tr><td colspan="4">No third-party tracker recorded.</td></tr>`
    : artifacts.trackers!.map((tracker) => `          <tr>${cell(tracker.name)}${cell(tracker.category)}${cell(tracker.sourceUrl ?? "")}${cell(tracker.line === undefined ? "" : String(tracker.line))}</tr>`).join("\n");
  const workerRowsHtml = artifacts?.serviceWorkers?.length
    ? artifacts.serviceWorkers.map((worker) => `          <tr>${cell(worker.targetUrl ?? worker.scriptUrl)}${cell(worker.scope ?? "browser default")}${cell(worker.sourceUrl)}${cell(worker.confidence)}</tr>`).join("\n")
    : `          <tr><td colspan="4">No static service-worker registration clue recorded.</td></tr>`;
  const cookieRowsHtml = artifacts?.cookieAttributes?.length
    ? artifacts.cookieAttributes.map((cookie) => `          <tr>${cell(cookie.route)}${cell(cookie.name)}${cell(cookie.secure ? "yes" : "no")}${cell(cookie.httpOnly ? "yes" : "no")}${cell(cookie.sameSite ?? "not set")}${cell(`${cookie.path ?? "—"} / ${cookie.domain ?? "—"}`)}</tr>`).join("\n")
    : `          <tr><td colspan="6">No cookie attribute observation recorded.</td></tr>`;
  const clientHeaderHtml = artifacts?.clientHintObservation
    ? `<p>User-Agent: <code>${escapeHtml(artifacts.clientHintObservation.userAgent)}</code></p><p>Accept: <code>${escapeHtml(artifacts.clientHintObservation.accept)}</code></p><p>Sec-CH headers: ${escapeHtml(artifacts.clientHintObservation.clientHintsSent.map((header) => `${header.name}: ${header.value}`).join(", ") || "none")}</p><p>${escapeHtml(artifacts.clientHintObservation.note)}</p>`
    : `<p>No request-header observation recorded.</p>`;
  const technologyRowsHtml =
    artifacts === undefined || artifacts.technologies.length === 0
      ? `          <tr><td colspan="3">No technology recorded.</td></tr>`
      : artifacts.technologies
          .map((technology) => `          <tr>${cell(technology.name)}${cell(technology.category ?? "")}${cell((technology.evidence ?? []).join(", "))}</tr>`)
          .join("\n");
  const findingRowsHtml =
    artifacts === undefined || artifacts.findings.length === 0
      ? `          <tr><td colspan="4">No finding recorded.</td></tr>`
      : artifacts.findings
          .map((finding) => `          <tr>${cell(finding.title)}${cell(finding.category)}${cell(finding.severity)}${cell(finding.evidence ?? "")}</tr>`)
          .join("\n");
  const reconstructionRowsHtml =
    artifacts === undefined || artifacts.reconstructions.length === 0
      ? `          <tr><td colspan="3">No reconstruction recorded.</td></tr>`
      : artifacts.reconstructions
          .map((entry) => `          <tr>${cell(entry.route)}${cell(entry.classification)}${cell(entry.device ?? "")}</tr>`)
          .join("\n");
  const annotationRowsHtml = artifacts?.annotations?.length
    ? artifacts.annotations.map((annotation) => `          <tr>${cell(annotation.evidenceId)}${cell(annotation.note)}${cell(annotation.updatedAt ?? "")}</tr>`).join("\n")
    : `          <tr><td colspan="3">No analyst annotations recorded.</td></tr>`;

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Mapper report - ${escapeHtml(input.target.url)}</title>
    <style>
      body { font-family: "Segoe UI", system-ui, sans-serif; color: #1b2430; margin: 2rem auto; max-width: 820px; line-height: 1.45; }
      h1 { font-size: 1.5rem; margin-bottom: 0.2rem; }
      h2 { font-size: 1.1rem; margin-top: 1.8rem; border-bottom: 1px solid #d7dee7; padding-bottom: 0.3rem; }
      .meta { color: #4a5666; font-size: 0.9rem; }
      .banner { background: #fff4e5; border: 1px solid #d9822b; border-radius: 8px; padding: 0.8rem 1rem; margin: 1.2rem 0; }
      .banner p { margin: 0.3rem 0 0; }
      table { width: 100%; border-collapse: collapse; font-size: 0.88rem; margin-top: 0.6rem; }
      th, td { text-align: left; padding: 0.4rem 0.5rem; border-bottom: 1px solid #e3e8ef; vertical-align: top; word-break: break-word; }
      thead th { background: #f6f8fb; font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.04em; color: #4a5666; }
      tbody th { width: 34%; font-weight: 600; }
      .off { color: #2e7d4f; font-weight: 600; }
      @media print {
        body { margin: 0.5in; }
        .banner { break-inside: avoid; }
      }
    </style>
  </head>
  <body>
    <header>
      <h1>Mapper assessment report</h1>
      <p class="meta">Target ${escapeHtml(input.target.url)}</p>
      <p class="meta">Session started ${escapeHtml(input.session.startedAt)}. Status ${escapeHtml(input.session.status ?? "recorded")}. Report generated ${escapeHtml(generatedAt)}.</p>
      ${input.session.roleProfileName ? `<p class="meta">Role-focused child session: ${escapeHtml(input.session.roleProfileName)}. Parent session: ${escapeHtml(input.session.parentSessionId ?? "not recorded")}.</p>` : ""}
    </header>

${banner}    <section id="scope">
      <h2>Assessment scope</h2>
      <table>
        <caption class="meta">Local and private scope values for this session</caption>
        <tbody>
${scopeRows}
        </tbody>
      </table>
    </section>

    <section id="endpoints"><h2>Discovered endpoints</h2><table><thead><tr><th scope="col">Method</th><th scope="col">Endpoint</th><th scope="col">Kind</th><th scope="col">Schema clues</th><th scope="col">Source</th></tr></thead><tbody>${endpointRowsHtml}</tbody></table><p>Schema clues are inferred from static source or observed form metadata; they are not server-validated contracts.</p></section>

    <section id="annotations"><h2>Evidence annotations</h2><table><thead><tr><th scope="col">Evidence ID</th><th scope="col">Annotation</th><th scope="col">Updated</th></tr></thead><tbody>${annotationRowsHtml}</tbody></table></section>

    <section id="trackers"><h2>Third-party integrations</h2><table><thead><tr><th scope="col">Name</th><th scope="col">Category</th><th scope="col">Source</th><th scope="col">Line</th></tr></thead><tbody>${trackerRowsHtml}</tbody></table></section>

    <section id="service-workers"><h2>Service-worker registration clues</h2><table><thead><tr><th scope="col">Script</th><th scope="col">Scope</th><th scope="col">Source</th><th scope="col">Confidence</th></tr></thead><tbody>${workerRowsHtml}</tbody></table><p>Static source evidence only. Workers were not executed and caches were not inspected.</p></section>

    <section id="cookie-attributes"><h2>Cookie attributes</h2><table><thead><tr><th scope="col">Route</th><th scope="col">Name</th><th scope="col">Secure</th><th scope="col">HttpOnly</th><th scope="col">SameSite</th><th scope="col">Path / Domain</th></tr></thead><tbody>${cookieRowsHtml}</tbody></table><p>Cookie values are excluded.</p></section>

    <section id="client-headers"><h2>Client request headers</h2>${clientHeaderHtml}</section>

${input.coverage ? `    <section id="coverage"><h2>Capture coverage</h2><p>Attempted ${input.coverage.attempted}; fetched ${input.coverage.fetched}; failed/blocked ${input.coverage.failed}; skipped ${input.coverage.skipped}; capped ${input.coverage.capped}; ${input.coverage.cancelled ? "cancelled with partial results" : "not cancelled"}.</p>${input.coverage.reasons.map((reason) => `<p>${escapeHtml(reason)}</p>`).join("")}</section>` : ""}

    <section id="blocked">
      <h2>Blocked addresses</h2>
      <table>
        <thead>
          <tr><th scope="col">URL</th><th scope="col">Host</th><th scope="col">Address class</th><th scope="col">Reason code</th></tr>
        </thead>
        <tbody>
${blockedRows}
        </tbody>
      </table>
    </section>

    <section id="structure">
      <h2>Discovered routes</h2>
      <table>
        <thead><tr><th scope="col">Path</th><th scope="col">Confidence</th><th scope="col">Evidence</th></tr></thead>
        <tbody>
${routeRowsHtml}
        </tbody>
      </table>
    </section>

    <section id="resources">
      <h2>Resources</h2>
      <table>
        <thead><tr><th scope="col">URL</th><th scope="col">Kind</th><th scope="col">Bytes</th></tr></thead>
        <tbody>
${resourceRowsHtml}
        </tbody>
      </table>
    </section>

    <section id="technology">
      <h2>Technology</h2>
      <table>
        <thead><tr><th scope="col">Name</th><th scope="col">Category</th><th scope="col">Evidence</th></tr></thead>
        <tbody>
${technologyRowsHtml}
        </tbody>
      </table>
    </section>

    <section id="findings">
      <h2>Findings</h2>
      <table>
        <thead><tr><th scope="col">Title</th><th scope="col">Category</th><th scope="col">Severity</th><th scope="col">Evidence</th></tr></thead>
        <tbody>
${findingRowsHtml}
        </tbody>
      </table>
    </section>

    <section id="reconstruction">
      <h2>Reconstruction summaries</h2>
      <table>
        <thead><tr><th scope="col">Route</th><th scope="col">Classification</th><th scope="col">Device</th></tr></thead>
        <tbody>
${reconstructionRowsHtml}
        </tbody>
      </table>
    </section>

    <section id="decisions">
      <h2>Scope decisions</h2>
      <table>
        <thead>
          <tr><th scope="col">Decision</th><th scope="col">URL</th><th scope="col">Reason code</th><th scope="col">Address class</th><th scope="col">Addresses</th></tr>
        </thead>
        <tbody>
${decisionRowsHtml}
        </tbody>
      </table>
    </section>
  </body>
</html>
`;
}
