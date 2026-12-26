import { prettyPrintJs } from "./prettyJs.ts";

export type SourceLanguage = "auto" | "javascript" | "css" | "html" | "json" | "graphql" | "plain";

export function detectSourceLanguage(url: string, body: string): Exclude<SourceLanguage, "auto"> {
  const path = url.split(/[?#]/, 1)[0]?.toLowerCase() ?? "";
  if (/\.(?:mjs|cjs|js|jsx|ts|tsx)$/.test(path) || /\.(?:js|mjs|cjs|jsx|ts|tsx)\.map$/.test(path)) return "javascript";
  if (/\.css$/.test(path)) return "css";
  if (/\.(?:html|htm|svg|xml)$/.test(path)) return "html";
  if (/\.json$/.test(path)) return "json";
  if (/\.(?:graphql|gql)$/.test(path)) return "graphql";
  const trimmed = body.trim();
  if (/^(?:<!doctype\s+html|<html\b|<svg\b)/i.test(trimmed)) return "html";
  if (/^[{[]/.test(trimmed)) {
    try { JSON.parse(trimmed); return "json"; } catch { /* continue with content sniffing */ }
  }
  if (/^(?:query|mutation|subscription|fragment)\s+[A-Za-z_]/.test(trimmed)) return "graphql";
  if (/[{}].*:/s.test(trimmed) && /(?:^|\n)\s*(?:--[\w-]+|[.#][\w-]+|@media\b)/.test(trimmed)) return "css";
  if (/\b(?:function|const|let|var|export|import)\b|=>/.test(trimmed)) return "javascript";
  return "plain";
}

function prettyCss(input: string): string {
  return prettyPrintJs(input, 60_000)
    .replace(/\s*:\s*/g, ": ")
    .replace(/;\s*(?=\S)/g, ";\n  ")
    .replace(/\{\s*/g, "{\n  ")
    .replace(/\s*\}/g, "\n}")
    .replace(/\n\s*\n/g, "\n");
}

function prettyHtml(input: string): string {
  const tokens = input.replace(/>\s*</g, ">\n<").split(/\r?\n/).flatMap((line) => line.match(/<[^>]+>|[^<]+/g) ?? []);
  const out: string[] = [];
  let depth = 0;
  for (const raw of tokens) {
    const token = raw.trim();
    if (!token) continue;
    const closing = /^<\//.test(token);
    const selfClosing = /\/\s*>$/.test(token) || /^<(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)\b/i.test(token);
    if (closing) depth = Math.max(0, depth - 1);
    out.push(`${"  ".repeat(Math.min(depth, 16))}${token}`);
    if (/^<[A-Za-z][^>]*>$/.test(token) && !selfClosing && !/^<(?:script|style)\b/i.test(token)) depth += 1;
  }
  return out.join("\n");
}

/** Best-effort local formatting. The original captured text should remain available in the UI. */
export function formatSource(body: string, language: SourceLanguage): string {
  const selected = language === "auto" ? detectSourceLanguage("", body) : language;
  if (selected === "json") {
    try { return JSON.stringify(JSON.parse(body), null, 2); }
    catch { throw new Error("This content is not valid JSON; raw text is unchanged."); }
  }
  if (selected === "html") return prettyHtml(body.slice(0, 60_000));
  if (selected === "css") return prettyCss(body);
  if (selected === "javascript" || selected === "graphql") return prettyPrintJs(body, 60_000);
  return body.slice(0, 60_000);
}

/** Parser-backed JS/TS formatting, loaded on demand so the parser is not in the initial UI bundle. */
export async function formatSourceWithParser(
  body: string,
  language: SourceLanguage,
): Promise<{ text: string; notice: string | null }> {
  const selected = language === "auto" ? detectSourceLanguage("", body) : language;
  if (selected !== "javascript") return { text: formatSource(body, selected), notice: null };
  const source = body.slice(0, 120_000);
  const ts = await import("typescript");
  const file = ts.createSourceFile("captured-source.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const printer = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed, removeComments: false });
  const text = printer.printFile(file);
  const parseIssues = (file as typeof file & { parseDiagnostics: readonly unknown[] }).parseDiagnostics.length;
  const capped = body.length > source.length;
  return {
    text,
    notice: [
      parseIssues > 0 ? `Parser recovered from ${parseIssues} syntax issue(s); inspect the original source before relying on formatting.` : null,
      capped ? "Formatting is limited to the first 120,000 characters." : null,
    ].filter(Boolean).join(" ") || null,
  };
}
