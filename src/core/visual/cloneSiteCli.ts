/**
 * CLI entrypoint spawned by Electron main process to build a temporary
 * multi-page offline sandbox clone in os.tmpdir().
 *
 * Accepts JSON input via argv[2] or stdin (preferred for large pre-rendered payloads).
 */

import { cloneSiteToTempDir, type SiteCloneRequest } from "./siteClone.ts";

async function readInput(): Promise<string> {
  if (typeof process.argv[2] === "string" && process.argv[2].length > 0) {
    return process.argv[2];
  }
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk);
  }
  return Buffer.concat(chunks).toString("utf8").trim();
}

const raw = await readInput();
if (raw.length === 0) {
  process.stderr.write("Missing site clone input.\n");
  process.exit(2);
}

let input: SiteCloneRequest;
try {
  input = JSON.parse(raw) as SiteCloneRequest;
} catch {
  process.stderr.write("Bad site clone input.\n");
  process.exit(2);
}

try {
  const manifest = await cloneSiteToTempDir(input);
  process.stdout.write(JSON.stringify(manifest));
  process.exit(0);
} catch (error) {
  process.stderr.write(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
