import { captureInteractiveSession } from "./playwrightAdapter.ts";

const raw = process.argv[2];
if (!raw) {
  process.stderr.write("Missing input.\n");
  process.exit(2);
}

try {
  const input = JSON.parse(raw) as { url: string; localScope?: boolean; localScopeReason?: string | null };
  const result = await captureInteractiveSession(input.url, {
    localScope: input.localScope === true,
    localScopeReason: input.localScopeReason ?? null,
  });
  process.stdout.write(JSON.stringify(result));
  process.exit(0);
} catch (err) {
  process.stderr.write(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
