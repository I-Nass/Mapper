import { spawn } from "node:child_process";
import { isIP } from "node:net";

export interface SshInventoryRequest {
  host: string;
  port?: number;
  username: string;
  privateKeyPath?: string;
  authorized: boolean;
}

export interface SshInventoryResult {
  host: string;
  port: number;
  username: string;
  collectedAt: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  checks: string[];
  limitations: string[];
}

const MAX_OUTPUT_BYTES = 512 * 1024;
const REMOTE_INVENTORY = [
  "printf '%s\\n' '## system'; uname -a",
  "printf '%s\\n' '## identity'; id",
  "printf '%s\\n' '## operating-system'; cat /etc/os-release 2>/dev/null || true",
  "printf '%s\\n' '## listening-sockets'; ss -lntuH 2>/dev/null || netstat -lntu 2>/dev/null || true",
  "printf '%s\\n' '## running-services'; systemctl list-units --type=service --state=running --plain --no-legend --no-pager 2>/dev/null | sed -n '1,150p' || true",
  "printf '%s\\n' '## containers'; (docker ps --format '{{.Names}}\t{{.Image}}\t{{.Ports}}' 2>/dev/null || podman ps --format '{{.Names}}\t{{.Image}}\t{{.Ports}}' 2>/dev/null) | sed -n '1,60p' || true",
  "printf '%s\\n' '## timers'; systemctl list-timers --plain --no-legend --no-pager 2>/dev/null | sed -n '1,40p' || true",
  "printf '%s\\n' '## web-vhosts'; ls -1 /etc/nginx/sites-enabled /etc/nginx/conf.d /etc/apache2/sites-enabled 2>/dev/null | sed -n '1,80p' || true",
].join("; ");

function validHost(host: string): boolean {
  if (host.length < 1 || host.length > 253 || /[\s/@\\?#]/.test(host)) return false;
  if (isIP(host)) return true;
  return host.split(".").every((label) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label));
}

export function validateSshInventoryRequest(input: SshInventoryRequest): Required<Omit<SshInventoryRequest, "privateKeyPath">> & { privateKeyPath?: string } {
  const host = input.host.trim();
  const username = input.username.trim();
  const port = input.port ?? 22;
  if (!input.authorized) throw new Error("Confirm that you are authorized to access this SSH host.");
  if (!validHost(host)) throw new Error("Enter one hostname or IP address without a scheme, username, path, or port suffix.");
  if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/.test(username)) throw new Error("Enter a valid SSH username.");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("SSH port must be between 1 and 65535.");
  const privateKeyPath = input.privateKeyPath?.trim() || undefined;
  if (privateKeyPath && /[\r\n]/.test(privateKeyPath)) throw new Error("The private key path is invalid.");
  return { host, username, port, privateKeyPath, authorized: true };
}

export async function collectSshInventory(input: SshInventoryRequest): Promise<SshInventoryResult> {
  const request = validateSshInventoryRequest(input);
  const args = [
    "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=8",
    "-o", "ServerAliveInterval=4", "-o", "ServerAliveCountMax=1", "-p", String(request.port),
  ];
  if (request.privateKeyPath) args.push("-i", request.privateKeyPath, "-o", "IdentitiesOnly=yes");
  args.push("--", `${request.username}@${request.host}`, REMOTE_INVENTORY);

  return new Promise((resolve, reject) => {
    const child = spawn("ssh", args, { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let total = 0;
    let exceeded = false;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, 30_000);
    timer.unref?.();
    const collect = (chunks: Buffer[]) => (chunk: Buffer) => {
      total += chunk.byteLength;
      if (total > MAX_OUTPUT_BYTES) {
        exceeded = true;
        child.kill();
        return;
      }
      chunks.push(Buffer.from(chunk));
    };
    child.stdout.on("data", collect(stdout));
    child.stderr.on("data", collect(stderr));
    child.on("error", (error) => { clearTimeout(timer); reject(new Error(`Could not start OpenSSH: ${error.message}`)); });
    child.on("close", (code) => {
      clearTimeout(timer);
      const out = Buffer.concat(stdout).toString("utf8");
      const err = `${Buffer.concat(stderr).toString("utf8")}${timedOut ? "\nSSH inventory stopped after the 30-second time limit." : ""}`;
      if (exceeded) {
        resolve({ host: request.host, port: request.port, username: request.username, collectedAt: new Date().toISOString(), exitCode: code ?? 1, stdout: out, stderr: `${err}\nOutput stopped at the ${MAX_OUTPUT_BYTES}-byte cap.`, checks: ["system identity", "OS release", "listening sockets", "running service names"], limitations: ["Read-only fixed inventory commands; no vulnerability tests or configuration changes.", "Only output captured before the safety cap is available."] });
        return;
      }
      resolve({ host: request.host, port: request.port, username: request.username, collectedAt: new Date().toISOString(), exitCode: code ?? 1, stdout: out, stderr: err, checks: ["system identity", "OS release", "listening sockets", "running service names"], limitations: ["Read-only fixed inventory commands; no vulnerability tests or configuration changes.", "The SSH host key must already be trusted in the system known_hosts file.", "Results depend on commands available to this account; no sudo is requested."] });
    });
  });
}
