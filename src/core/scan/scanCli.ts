import { scanPage } from "./scanPage.ts";

const raw = process.argv[2];
if (typeof raw !== "string" || raw.length === 0) {
  process.stderr.write("Missing scan input.\n");
  process.exit(2);
}

let input: {
  requestedUrl: string;
  localScope: boolean;
  localScopeReason: string | null;
  headers?: Record<string, string>;
  cookies?: Array<{ name: string; value: string }>;
};
try {
  input = JSON.parse(raw) as typeof input;
} catch {
  process.stderr.write("Bad scan input.\n");
  process.exit(2);
}

try {
  const result = await scanPage(input.requestedUrl, {
    localScope: input.localScope === true,
    localScopeReason: input.localScopeReason ?? null,
    headers: input.headers,
    cookies: input.cookies,
  });
  process.stdout.write(JSON.stringify(result));
  process.exit(0);
} catch (error) {
  process.stderr.write(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
