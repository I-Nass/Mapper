import { correlateWhiteboxSource } from "./whiteboxCorrelate.ts";

const raw = process.argv[2];
if (!raw) {
  process.stderr.write("Missing whitebox input.\n");
  process.exit(2);
}

try {
  const input = JSON.parse(raw) as { rootDir: string; endpoints: string[] };
  const result = correlateWhiteboxSource(input.rootDir, input.endpoints ?? []);
  process.stdout.write(JSON.stringify(result));
  process.exit(0);
} catch (err) {
  process.stderr.write(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
