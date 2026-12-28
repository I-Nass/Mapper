import { runDomainRecon } from "./recon.ts";

const input = process.argv[2] ?? "{}";

try {
  const payload = JSON.parse(input) as { domain?: unknown };
  if (typeof payload.domain !== "string") throw new Error("A domain name is required.");
  const result = await runDomainRecon(payload.domain);
  process.stdout.write(JSON.stringify(result));
} catch (error) {
  process.stderr.write(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
