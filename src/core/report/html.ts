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

    <section id="findings">
      <h2>Findings</h2>
      <p class="meta">No finding is recorded in this phase. The scope evidence above is the full content of this report.</p>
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
