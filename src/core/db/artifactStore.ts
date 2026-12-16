/**
 * Managed local artifact storage on disk (Spec Section 11.3).
 *
 * Keeps large screenshots, fetched text bundles, and unpacked source maps on
 * disk outside PGlite, keyed by sessionId.
 */

import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CrawlResult } from "../discovery/crawler.ts";

export interface SavedDiskArtifacts {
  directory: string;
  files: string[];
}

function safeFileName(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 120) || "artifact";
}

export function saveArtifactFiles(baseDir: string, sessionId: string, crawl: CrawlResult): SavedDiskArtifacts {
  const dir = join(baseDir, safeFileName(sessionId));
  mkdirSync(dir, { recursive: true });
  const files: string[] = [];

  if (crawl.screenshots) {
    const shotDir = join(dir, "screenshots");
    mkdirSync(shotDir, { recursive: true });
    for (const [route, b64] of Object.entries(crawl.screenshots)) {
      const name = `${safeFileName(route)}.png`;
      const full = join(shotDir, name);
      writeFileSync(full, Buffer.from(b64, "base64"));
      files.push(`screenshots/${name}`);
    }
  }

  if (crawl.bodies) {
    const bodyDir = join(dir, "bodies");
    mkdirSync(bodyDir, { recursive: true });
    for (const [url, text] of Object.entries(crawl.bodies)) {
      const name = `${safeFileName(url)}.txt`;
      const full = join(bodyDir, name);
      writeFileSync(full, text, "utf8");
      files.push(`bodies/${name}`);
    }
  }

  if (crawl.sourceMaps && crawl.sourceMaps.length > 0) {
    const smDir = join(dir, "sourcemaps");
    mkdirSync(smDir, { recursive: true });
    for (const sm of crawl.sourceMaps) {
      const name = `${safeFileName(sm.mapUrl)}.json`;
      const full = join(smDir, name);
      writeFileSync(full, JSON.stringify(sm, null, 2), "utf8");
      files.push(`sourcemaps/${name}`);
    }
  }

  return { directory: dir, files };
}

export function listArtifactFiles(baseDir: string, sessionId: string): string[] {
  const dir = join(baseDir, safeFileName(sessionId));
  const out: string[] = [];
  try {
    for (const sub of readdirSync(dir)) {
      const subPath = join(dir, sub);
      try {
        for (const f of readdirSync(subPath)) {
          out.push(`${sub}/${f}`);
        }
      } catch {
        out.push(sub);
      }
    }
  } catch {
    return [];
  }
  return out;
}
