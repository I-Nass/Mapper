import { secureFetch } from "./guard.ts";

interface Input {
  url: string;
  localScope?: boolean;
  localScopeReason?: string | null;
  headers?: Record<string, string>;
  cookies?: Array<{ name: string; value: string }>;
  maxResponseBytes?: number;
}

const raw = process.argv[2];
if (!raw) {
  process.stderr.write("Missing resource input.\n");
  process.exit(2);
}

try {
  const input = JSON.parse(raw) as Input;
  const maxResponseBytes = Math.max(1, Math.min(input.maxResponseBytes ?? 5 * 1024 * 1024, 20 * 1024 * 1024));
  const result = await secureFetch(input.url, {
    localScope: input.localScope === true,
    localScopeReason: input.localScopeReason ?? null,
    headers: input.headers,
    cookies: input.cookies,
    maxResponseBytes,
  });
  process.stdout.write(JSON.stringify({
    url: result.url,
    status: result.status,
    contentType: typeof result.headers["content-type"] === "string" ? result.headers["content-type"] : null,
    body: result.body,
    bytes: Buffer.byteLength(result.body, "utf8"),
  }));
} catch (error) {
  process.stderr.write(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
