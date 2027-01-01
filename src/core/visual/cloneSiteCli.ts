/**
 * CLI entrypoint spawned by Electron main process to build a temporary
 * multi-page offline sandbox clone in os.tmpdir().
 */

import { cloneSiteToTempDir, type SiteCloneRequest } from "./siteClone.ts";

const raw = process.argv[2];
if (typeof raw !== "string" || raw.length === 0) {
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
