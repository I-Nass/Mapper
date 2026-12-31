/**
 * Passive DNS/Email security posture, provider clustering, and CNAME takeover
 * hint analysis over DomainReconResult records.
 */

import type { DomainReconResult } from "./recon.ts";

export interface DomainPostureCheck {
  id: string;
  label: string;
  status: "pass" | "warn" | "info";
  detail: string;
}

export interface ProviderCluster {
  provider: string;
  matches: string[];
}

export interface DanglingCnameHint {
  subdomain: string;
  target: string;
  provider: string;
  note: string;
}

export interface DomainPostureSummary {
  checks: DomainPostureCheck[];
  providers: ProviderCluster[];
  danglingCnames: DanglingCnameHint[];
}

const PROVIDER_PATTERNS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  { name: "Cloudflare", pattern: /cloudflare\.com|cloudflare\.net|cdn\.cloudflare/i },
  { name: "Vercel", pattern: /vercel-dns\.com|vercel\.app|zeit\.co/i },
  { name: "AWS", pattern: /amazonaws\.com|awsdns|cloudfront\.net|elb\.amazonaws/i },
  { name: "Google Cloud / Workspace", pattern: /google\.com|googlehosted\.com|aspmx\.l\.google|ghs\.google/i },
  { name: "Microsoft Azure / 365", pattern: /azurewebsites\.net|trafficmanager\.net|outlook\.com|mail\.protection\.outlook/i },
  { name: "GitHub Pages", pattern: /github\.io|githubusercontent\.com/i },
  { name: "Netlify", pattern: /netlify\.app|netlify\.com/i },
  { name: "Fastly", pattern: /fastly\.net|fastlylb\.net/i },
];

const TAKEOVER_CNAME_PATTERNS: ReadonlyArray<{ provider: string; pattern: RegExp }> = [
  { provider: "GitHub Pages", pattern: /\.github\.io\.?$/i },
  { provider: "Heroku", pattern: /\.herokuapp\.com\.?$/i },
  { provider: "AWS S3", pattern: /\.s3[.-][a-z0-9-]*amazonaws\.com\.?$/i },
  { provider: "AWS CloudFront", pattern: /\.cloudfront\.net\.?$/i },
  { provider: "Azure App Service", pattern: /\.azurewebsites\.net\.?$/i },
  { provider: "Netlify", pattern: /\.netlify\.app\.?$/i },
  { provider: "Vercel", pattern: /\.vercel-dns\.com\.?$/i },
];

export function analyseDomainPosture(result: DomainReconResult): DomainPostureSummary {
  const checks: DomainPostureCheck[] = [];
  const txtRecords = result.records.filter((r) => r.type === "TXT");
  const caaRecords = result.records.filter((r) => r.type === "CAA");

  const spf = txtRecords.find((r) => /v=spf1/i.test(r.value));
  if (spf) {
    const strict = /-all\b/i.test(spf.value);
    checks.push({
      id: "spf",
      label: "SPF (Email Sender Policy)",
      status: strict ? "pass" : "warn",
      detail: strict
        ? `Strict SPF policy observed (${spf.value.slice(0, 90)}).`
        : `SPF present without hard-fail (-all): ${spf.value.slice(0, 90)}.`,
    });
  } else {
    checks.push({
      id: "spf",
      label: "SPF (Email Sender Policy)",
      status: "warn",
      detail: "No v=spf1 TXT record observed on the queried domain.",
    });
  }

  const dmarc = txtRecords.find((r) => /v=DMARC1/i.test(r.value));
  if (dmarc) {
    const enforced = /p=(?:reject|quarantine)/i.test(dmarc.value);
    checks.push({
      id: "dmarc",
      label: "DMARC Policy",
      status: enforced ? "pass" : "warn",
      detail: enforced
        ? `Enforced DMARC policy observed (${dmarc.value.slice(0, 90)}).`
        : `DMARC observed with monitoring-only or unclear policy: ${dmarc.value.slice(0, 90)}.`,
    });
  } else {
    checks.push({
      id: "dmarc",
      label: "DMARC Policy",
      status: "info",
      detail: "No DMARC TXT record observed in the root/candidate TXT set (check _dmarc.<domain>).",
    });
  }

  checks.push({
    id: "caa",
    label: "CAA (Certificate Authority Authorization)",
    status: caaRecords.length > 0 ? "pass" : "info",
    detail:
      caaRecords.length > 0
        ? `${caaRecords.length} CAA record(s) restrict certificate issuance.`
        : "No CAA record observed; any public CA may issue certificates for this domain.",
  });

  if (result.rdap) {
    checks.push({
      id: "dnssec",
      label: "DNSSEC Delegation",
      status: result.rdap.delegationSigned === true ? "pass" : "info",
      detail:
        result.rdap.delegationSigned === true
          ? "RDAP reports DNSSEC delegation is signed."
          : "RDAP reports DNSSEC delegation is not signed or unknown.",
    });
  }

  // Provider clustering
  const clusterMap = new Map<string, Set<string>>();
  for (const rec of result.records) {
    if (rec.type === "CT") continue;
    for (const p of PROVIDER_PATTERNS) {
      if (p.pattern.test(rec.value)) {
        const set = clusterMap.get(p.name) ?? new Set<string>();
        set.add(`${rec.name} (${rec.type})`);
        clusterMap.set(p.name, set);
      }
    }
  }
  const providers: ProviderCluster[] = [...clusterMap.entries()]
    .map(([provider, set]) => ({ provider, matches: [...set].sort() }))
    .sort((a, b) => b.matches.length - a.matches.length);

  // Passive dangling CNAME hints (CNAME points to cloud/SaaS host without observed A/AAAA answer)
  const resolvedHosts = new Set(
    result.records.filter((r) => r.type === "A" || r.type === "AAAA").map((r) => r.name.toLowerCase()),
  );
  const danglingCnames: DanglingCnameHint[] = [];
  for (const rec of result.records) {
    if (rec.type !== "CNAME") continue;
    const matched = TAKEOVER_CNAME_PATTERNS.find((p) => p.pattern.test(rec.value));
    if (!matched) continue;
    if (!resolvedHosts.has(rec.name.toLowerCase())) {
      danglingCnames.push({
        subdomain: rec.name,
        target: rec.value,
        provider: matched.provider,
        note: "Inferred lead: CNAME points to a third-party cloud host with no observed A/AAAA record. Verify ownership before assuming takeover risk.",
      });
    }
  }

  return { checks, providers, danglingCnames };
}
