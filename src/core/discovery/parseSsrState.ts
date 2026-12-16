/**
 * SSR Hydration Payload Inspector (__NEXT_DATA__, __NUXT__, __remixContext).
 */

export interface SsrStateBlob {
  framework: "Next.js" | "Nuxt" | "Remix";
  sourceUrl: string;
  keys: string[];
  preview: string;
}

export function extractSsrState(html: string, sourceUrl: string): SsrStateBlob[] {
  const blobs: SsrStateBlob[] = [];

  const nextMatch = /<script\b[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (nextMatch !== null) {
    try {
      const parsed = JSON.parse(nextMatch[1]) as Record<string, unknown>;
      blobs.push({
        framework: "Next.js",
        sourceUrl,
        keys: Object.keys(parsed),
        preview: JSON.stringify(parsed, null, 2).slice(0, 4000),
      });
    } catch {
      // Ignore malformed JSON.
    }
  }

  const nuxtMatch = /window\.__NUXT__\s*=\s*(\{[\s\S]*?\});?\s*<\/script>/i.exec(html);
  if (nuxtMatch !== null) {
    blobs.push({
      framework: "Nuxt",
      sourceUrl,
      keys: ["__NUXT__"],
      preview: nuxtMatch[1].slice(0, 4000),
    });
  }

  const remixMatch = /window\.__remixContext\s*=\s*(\{[\s\S]*?\});?\s*<\/script>/i.exec(html);
  if (remixMatch !== null) {
    blobs.push({
      framework: "Remix",
      sourceUrl,
      keys: ["__remixContext"],
      preview: remixMatch[1].slice(0, 4000),
    });
  }

  return blobs;
}
