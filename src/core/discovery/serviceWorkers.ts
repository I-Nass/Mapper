export interface ServiceWorkerRegistrationEvidence {
  scriptUrl: string;
  targetUrl?: string;
  scope: string | null;
  sourceUrl: string;
  confidence: "inferred";
  evidence: string;
}

/** Extract static service-worker registration clues; it does not register or run the worker. */
export function extractServiceWorkerRegistrations(source: string, sourceUrl: string): ServiceWorkerRegistrationEvidence[] {
  const output: ServiceWorkerRegistrationEvidence[] = [];
  const seen = new Set<string>();
  const regex = /(?:navigator\s*\.\s*serviceWorker|serviceWorker)\s*\.\s*register\s*\(\s*(["'`])([^"'`]{1,2000})\1\s*(?:,\s*\{([^}]{0,2000})\})?/gi;
  for (const match of source.matchAll(regex)) {
    const scriptUrl = match[2]?.trim();
    if (!scriptUrl) continue;
    const scopeMatch = /\bscope\s*:\s*(["'`])([^"'`]{1,1000})\1/i.exec(match[3] ?? "");
    const scope = scopeMatch?.[2] ?? null;
    const key = `${scriptUrl}|${scope ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    output.push({
      scriptUrl,
      scope,
      sourceUrl,
      confidence: "inferred",
      evidence: match[0].slice(0, 2400),
    });
  }
  return output;
}
