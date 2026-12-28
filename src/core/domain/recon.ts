/**
 * Bounded passive domain evidence collection. This module queries only fixed
 * public metadata services; it never connects to discovered web hosts.
 */

export type DomainRecordType = "CT" | "A" | "AAAA" | "MX" | "NS" | "TXT" | "CAA";

export interface DomainEvidence {
  id: string;
  name: string;
  type: DomainRecordType;
  value: string;
  source: string;
  confidence: "observed";
}

export interface DomainReconResult {
  domain: string;
  subdomains: string[];
  candidateLimitReached: boolean;
  records: DomainEvidence[];
  queriedNames: number;
  failedLookups: Array<{ name: string; type: string; reason: string }>;
  sources: string[];
  completedAt: string;
}

const DNS_TYPES: readonly Exclude<DomainRecordType, "CT">[] = ["A", "AAAA", "MX", "NS", "TXT", "CAA"];
const CT_SOURCE = "crt.sh certificate-transparency search";
const DNS_SOURCE = "Google Public DNS-over-HTTPS";
const MAX_CANDIDATES = 40;

export function normalizeReconDomain(input: string): string {
  const raw = input.trim().replace(/\.$/, "").toLowerCase();
  if (!raw || /[\s/@?#:]/.test(raw) || raw.includes("\\")) throw new Error("Enter a bare public domain name without a scheme, path, port, or credentials.");
  let hostname: string;
  try {
    hostname = new URL(`https://${raw}`).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    throw new Error("Enter a valid domain name.");
  }
  if (hostname !== raw || hostname.length > 253 || !hostname.includes(".") || hostname.split(".").some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    throw new Error("Enter a valid fully qualified domain name.");
  }
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(hostname) || hostname.includes(":")) throw new Error("Domain Recon accepts a domain name, not an IP address.");
  if (["localhost", "local", "internal", "test", "invalid", "example"].some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`))) {
    throw new Error("Domain Recon is for public domain names. Local, reserved, and example domains are not queried.");
  }
  return hostname;
}

export function isSubdomainOf(name: string, domain: string): boolean {
  const normalized = name.toLowerCase().replace(/\.$/, "");
  return normalized === domain || normalized.endsWith(`.${domain}`);
}

function recordId(name: string, type: DomainRecordType, value: string): string {
  return `${type}:${name}:${value}`;
}

function addRecord(records: DomainEvidence[], seen: Set<string>, entry: Omit<DomainEvidence, "id" | "confidence">): void {
  const key = `${entry.type}|${entry.name}|${entry.value}`;
  if (seen.has(key)) return;
  seen.add(key);
  records.push({ ...entry, id: recordId(entry.name, entry.type, entry.value), confidence: "observed" });
}

async function readJson(url: string, fetcher: typeof fetch): Promise<unknown> {
  const response = await fetcher(url, { method: "GET", redirect: "error", headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Metadata source returned HTTP ${response.status}.`);
  const text = await response.text();
  if (new TextEncoder().encode(text).byteLength > 8_000_000) throw new Error("Metadata response exceeded the 8 MB safety cap.");
  return JSON.parse(text) as unknown;
}

interface DnsAnswer { type?: number; data?: string }
interface DnsResponse { Answer?: DnsAnswer[] }
interface CtEntry { name_value?: string; common_name?: string }

function dnsTypeNumber(type: Exclude<DomainRecordType, "CT">): number {
  return ({ A: 1, NS: 2, MX: 15, TXT: 16, AAAA: 28, CAA: 257 } as const)[type];
}

export async function runDomainRecon(input: string, fetcher: typeof fetch = fetch): Promise<DomainReconResult> {
  const domain = normalizeReconDomain(input);
  const records: DomainEvidence[] = [];
  const seen = new Set<string>();
  const failedLookups: DomainReconResult["failedLookups"] = [];
  let subdomains: string[] = [];
  let candidateLimitReached = false;

  try {
    const ct = await readJson(`https://crt.sh/?q=%25.${encodeURIComponent(domain)}&output=json`, fetcher);
    if (Array.isArray(ct)) {
      const names = new Set<string>();
      for (const raw of ct.slice(0, 20_000)) {
        const entry = raw as CtEntry;
        for (const candidate of [entry.name_value, entry.common_name]) {
          for (const rawName of (candidate ?? "").split(/\r?\n/)) {
            const name = rawName.trim().toLowerCase().replace(/^\*\./, "").replace(/\.$/, "");
            if (!name || name.includes("*") || !isSubdomainOf(name, domain)) continue;
            names.add(name);
          }
        }
      }
      const sortedNames = [...names].sort((a, b) => a.localeCompare(b));
      candidateLimitReached = sortedNames.length > MAX_CANDIDATES;
      subdomains = sortedNames.slice(0, MAX_CANDIDATES);
      for (const name of subdomains) addRecord(records, seen, { name, type: "CT", value: "Name appeared in a public certificate-transparency result; certificate validity is not assessed.", source: CT_SOURCE });
    } else {
      failedLookups.push({ name: domain, type: "CT", reason: "The certificate-transparency source returned an unexpected response." });
    }
  } catch (error) {
    failedLookups.push({ name: domain, type: "CT", reason: error instanceof Error ? error.message : String(error) });
  }

  const names = [domain, ...subdomains];
  let cursor = 0;
  const workers = Array.from({ length: 4 }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= names.length) return;
      const name = names[index];
      const types: readonly Exclude<DomainRecordType, "CT">[] = name === domain ? DNS_TYPES : ["A", "AAAA"];
      for (const type of types) {
        try {
          const query = new URL("https://dns.google/resolve");
          query.searchParams.set("name", name);
          query.searchParams.set("type", type);
          const result = await readJson(query.toString(), fetcher) as DnsResponse;
          for (const answer of result.Answer ?? []) {
            if (answer.type !== dnsTypeNumber(type) || typeof answer.data !== "string") continue;
            addRecord(records, seen, { name, type, value: answer.data.slice(0, 2_000), source: DNS_SOURCE });
          }
        } catch (error) {
          failedLookups.push({ name, type, reason: error instanceof Error ? error.message : String(error) });
        }
      }
    }
  });
  await Promise.all(workers);

  return {
    domain,
    subdomains,
    candidateLimitReached,
    records,
    queriedNames: names.length,
    failedLookups,
    sources: [CT_SOURCE, DNS_SOURCE],
    completedAt: new Date().toISOString(),
  };
}
