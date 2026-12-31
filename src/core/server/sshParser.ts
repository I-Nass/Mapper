/**
 * Structured parser and snapshot differ for read-only SSH server inventory output.
 */

export interface ParsedListener {
  protocol: string;
  bindAddress: string;
  port: string;
  exposure: "public" | "loopback";
  raw: string;
}

export interface ParsedService {
  unit: string;
  description: string;
}

export interface ParsedSshInventory {
  kernel: string | null;
  identity: string | null;
  osName: string | null;
  listeners: ParsedListener[];
  services: ParsedService[];
  containers: string[];
  timers: string[];
  vhosts: string[];
}

export interface SshInventoryDiff {
  addedListeners: string[];
  removedListeners: string[];
  addedServices: string[];
  removedServices: string[];
  addedContainers: string[];
  removedContainers: string[];
}

function splitSections(stdout: string): Record<string, string[]> {
  const sections: Record<string, string[]> = {};
  let current = "_root";
  for (const raw of stdout.split(/\r?\n/)) {
    const heading = /^##\s+([a-z0-9-]+)\s*$/i.exec(raw.trim());
    if (heading) {
      current = heading[1].toLowerCase();
      sections[current] = sections[current] ?? [];
      continue;
    }
    sections[current] = sections[current] ?? [];
    if (raw.trim() !== "") sections[current].push(raw.trim());
  }
  return sections;
}

function parseListenerLine(line: string): ParsedListener | null {
  if (/^(?:Proto|Netid|Active)/i.test(line)) return null;
  const cols = line.split(/\s+/);
  if (cols.length < 4) return null;
  const protocol = cols[0] ?? "tcp";
  // ss -lntuH: tcp LISTEN 0 128 0.0.0.0:80 0.0.0.0:*
  // netstat -lntu: tcp 0 0 127.0.0.1:5432 0.0.0.0:* LISTEN
  const localCol = cols.find((c, idx) => idx >= 3 && /:\d+$/.test(c));
  if (!localCol) return null;
  const lastColon = localCol.lastIndexOf(":");
  const bindAddress = localCol.slice(0, lastColon).replace(/^\[|\]$/g, "") || "*";
  const port = localCol.slice(lastColon + 1);
  const isLoopback =
    bindAddress === "127.0.0.1" ||
    bindAddress === "::1" ||
    bindAddress.startsWith("127.") ||
    bindAddress.toLowerCase() === "localhost";
  return {
    protocol,
    bindAddress,
    port,
    exposure: isLoopback ? "loopback" : "public",
    raw: line,
  };
}

export function parseSshInventory(stdout: string): ParsedSshInventory {
  const sections = splitSections(stdout);
  const kernel = sections["system"]?.[0] ?? null;
  const identity = sections["identity"]?.[0] ?? null;

  let osName: string | null = null;
  for (const line of sections["operating-system"] ?? []) {
    const m = /^PRETTY_NAME="?([^"]+)"?$/i.exec(line);
    if (m) {
      osName = m[1];
      break;
    }
  }

  const listeners: ParsedListener[] = [];
  const seenListeners = new Set<string>();
  for (const line of sections["listening-sockets"] ?? []) {
    const parsed = parseListenerLine(line);
    if (!parsed) continue;
    const key = `${parsed.protocol}:${parsed.bindAddress}:${parsed.port}`;
    if (seenListeners.has(key)) continue;
    seenListeners.add(key);
    listeners.push(parsed);
  }

  const services: ParsedService[] = [];
  for (const line of sections["running-services"] ?? []) {
    const cols = line.split(/\s+/);
    const unit = cols[0] ?? "";
    if (!unit || !unit.includes(".service")) continue;
    const description = cols.slice(4).join(" ");
    services.push({ unit, description });
  }

  const containers = (sections["containers"] ?? []).filter(Boolean);
  const timers = (sections["timers"] ?? []).filter(Boolean);
  const vhosts = (sections["web-vhosts"] ?? []).filter((l) => !l.endsWith(":"));

  return { kernel, identity, osName, listeners, services, containers, timers, vhosts };
}

function diffList(after: readonly string[], before: readonly string[]): string[] {
  const set = new Set(before);
  return [...new Set(after.filter((x) => !set.has(x)))].sort();
}

export function diffSshInventories(beforeStdout: string, afterStdout: string): SshInventoryDiff {
  const b = parseSshInventory(beforeStdout);
  const a = parseSshInventory(afterStdout);
  const bListeners = b.listeners.map((l) => `${l.protocol} ${l.bindAddress}:${l.port}`);
  const aListeners = a.listeners.map((l) => `${l.protocol} ${l.bindAddress}:${l.port}`);
  const bServices = b.services.map((s) => s.unit);
  const aServices = a.services.map((s) => s.unit);
  return {
    addedListeners: diffList(aListeners, bListeners),
    removedListeners: diffList(bListeners, aListeners),
    addedServices: diffList(aServices, bServices),
    removedServices: diffList(bServices, aServices),
    addedContainers: diffList(a.containers, b.containers),
    removedContainers: diffList(b.containers, a.containers),
  };
}
