import { collectSshInventory } from "./sshInventory.ts";

try {
  const payload = JSON.parse(process.argv[2] ?? "{}") as Parameters<typeof collectSshInventory>[0];
  const result = await collectSshInventory(payload);
  process.stdout.write(JSON.stringify(result));
  process.exitCode = 0;
} catch (error) {
  process.stderr.write(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
