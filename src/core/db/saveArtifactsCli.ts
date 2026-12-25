import { saveArtifactFiles } from "./artifactStore.ts";
import type { CrawlResult } from "../discovery/crawler.ts";

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

const raw = process.argv[2] || (await readStdin());
if (!raw) {
  process.stderr.write("Missing input.\n");
  process.exit(2);
}

try {
  const input = JSON.parse(raw) as { baseDir: string; sessionId: string; crawl: CrawlResult };
  const saved = saveArtifactFiles(input.baseDir, input.sessionId, input.crawl);
  process.stdout.write(JSON.stringify(saved));
  process.exit(0);
} catch (err) {
  process.stderr.write(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
