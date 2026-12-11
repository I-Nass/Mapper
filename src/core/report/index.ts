/**
 * Mapper reports (Section 25.7, Phase 5).
 *
 *   const input = reportInputFromSession(session, decisions);
 *   const html = renderHtmlReport(input);
 *   const pdf = renderPdfReport(input);
 *   const json = renderJsonReport(input);
 *   const csv = renderCsvReport(input);
 *   const diff = compareScope(oldInput, newInput);
 */

export { SCOPE_BANNER_TEXT, NO_REASON_TEXT, buildScopeSection, decisionRows } from "./scope.ts";
export type { BlockedRow, ScopeRow, ScopeSection } from "./scope.ts";

export { escapeHtml, renderHtmlReport } from "./html.ts";
export { buildJsonReport, renderJsonReport } from "./json.ts";
export type { ReportJson, ScopeJson } from "./json.ts";
export { CSV_HEADER, escapeCsvCell, renderCsvReport } from "./csv.ts";
export { pdfPageCount, renderPdf, toPdfText } from "./pdf.ts";
export type { PdfLine } from "./pdf.ts";
export { renderPdfReport } from "./pdfReport.ts";
export { buildUrlList } from "./urlList.ts";
export type { UrlListInput } from "./urlList.ts";
export { compareScope } from "./compare.ts";
export type { ComparisonRow, ScopeComparison } from "./compare.ts";
export { renderSarifReport } from "./sarif.ts";
export { renderMarkdownReport } from "./markdown.ts";
export type { ReportTemplateOptions } from "./markdown.ts";
export type { ReportArtifacts, ReportDecision, ReportInput } from "./types.ts";
