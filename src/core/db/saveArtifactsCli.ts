import { saveArtifactFiles } from "./artifactStore.ts";
import type { CrawlResult } from "../discovery/crawler.ts";

const raw = process.argv[2];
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
