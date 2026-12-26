/**
 * Offline library version extraction & known-outdated advisory cross-reference.
 */

export interface LibraryVersionMatch {
  library: string;
  version: string;
  sourceUrl: string;
  advisory: string | null;
  severity: "info" | "low" | "medium" | "high";
}

export interface UnversionedLibraryMatch {
  library: string;
  sourceUrl: string;
}

const LIBRARY_RESOURCE_HINTS: ReadonlyArray<{ library: string; pattern: RegExp }> = [
  { library: "jQuery", pattern: /(?:^|[/@_-])jquery(?:[./@_-]|$)/i },
  { library: "Lodash", pattern: /(?:^|[/@_-])lodash(?:[./@_-]|$)/i },
  { library: "AngularJS", pattern: /(?:^|[/@_-])angular(?:\.min)?\.js(?:[?#]|$)/i },
  { library: "Bootstrap", pattern: /(?:^|[/@_-])bootstrap(?:[./@_-]|$)/i },
  { library: "Moment.js", pattern: /(?:^|[/@_-])moment(?:[./@_-]|$)/i },
  { library: "React", pattern: /(?:^|[/@_-])react(?:-dom)?(?:[./@_-]|$)/i },
  { library: "Vue", pattern: /(?:^|[/@_-])vue(?:\.runtime)?(?:[./@_-]|$)/i },
  { library: "Svelte", pattern: /(?:^|[/@_-])svelte(?:[./@_-]|$)/i },
];

interface AdvisoryRule {
  library: string;
  urlPattern: RegExp;
  bodyPattern?: RegExp;
  checkOutdated: (version: string) => { advisory: string; severity: LibraryVersionMatch["severity"] } | null;
}

function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) < (pb[i] ?? 0)) return -1;
    if ((pa[i] ?? 0) > (pb[i] ?? 0)) return 1;
  }
  return 0;
}

const RULES: readonly AdvisoryRule[] = [
  {
    library: "jQuery",
    urlPattern: /jquery[-.@/](\d+\.\d+\.\d+)/i,
    bodyPattern: /jQuery\s+v?(\d+\.\d+\.\d+)/i,
    checkOutdated: (v) =>
      compareSemver(v, "3.5.0") < 0
        ? { advisory: `jQuery ${v} < 3.5.0 has known DOM XSS advisories (CVE-2020-11022/11023).`, severity: "medium" }
        : null,
  },
  {
    library: "Lodash",
    urlPattern: /lodash[-.@/](\d+\.\d+\.\d+)/i,
    bodyPattern: /Lodash\s+(\d+\.\d+\.\d+)/i,
    checkOutdated: (v) =>
      compareSemver(v, "4.17.21") < 0
        ? { advisory: `Lodash ${v} < 4.17.21 has prototype pollution / ReDoS advisories.`, severity: "medium" }
        : null,
  },
  {
    library: "AngularJS (1.x)",
    urlPattern: /angular(?:\.min)?\.js.*?(\d+\.\d+\.\d+)|angularjs\/(\d+\.\d+\.\d+)/i,
    bodyPattern: /ng-version=["'](\d+\.\d+\.\d+)["']/,
    checkOutdated: (v) =>
      v.startsWith("1.")
        ? { advisory: `AngularJS ${v} reached End of Life (EOL) and receives no security patches.`, severity: "high" }
        : null,
  },
  {
    library: "Bootstrap",
    urlPattern: /bootstrap[-.@/](\d+\.\d+\.\d+)/i,
    bodyPattern: /Bootstrap\s+v?(\d+\.\d+\.\d+)/i,
    checkOutdated: (v) =>
      compareSemver(v, "4.3.1") < 0
        ? { advisory: `Bootstrap ${v} < 4.3.1 has known tooltip/popover XSS advisories.`, severity: "low" }
        : null,
  },
  {
    library: "Moment.js",
    urlPattern: /moment[-.@/](\d+\.\d+\.\d+)/i,
    checkOutdated: (v) =>
      compareSemver(v, "2.29.4") < 0
        ? { advisory: `Moment.js ${v} < 2.29.4 has path traversal / ReDoS advisories.`, severity: "low" }
        : null,
  },
];

export function checkLibraryAdvisories(
  resources: ReadonlyArray<{ url: string }>,
  bodies: Record<string, string> = {},
): LibraryVersionMatch[] {
  const matches: LibraryVersionMatch[] = [];
  const seen = new Set<string>();

  for (const res of resources) {
    const body = bodies[res.url] ?? "";
    for (const rule of RULES) {
      const m = rule.urlPattern.exec(res.url) ?? (rule.bodyPattern ? rule.bodyPattern.exec(body.slice(0, 4000)) : null);
      if (!m) continue;
      const version = m[1] ?? m[2];
      if (!version) continue;
      const key = `${rule.library}@${version}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const adv = rule.checkOutdated(version);
      matches.push({
        library: rule.library,
        version,
        sourceUrl: res.url,
        advisory: adv?.advisory ?? null,
        severity: adv?.severity ?? "info",
      });
    }
  }

  return matches;
}

/** Resource-name clues only; these matches do not establish a dependency or vulnerable version. */
export function findUnversionedLibraryHints(
  resources: ReadonlyArray<{ url: string }>,
  versioned: readonly LibraryVersionMatch[] = [],
): UnversionedLibraryMatch[] {
  const versionedSources = new Set(versioned.map((entry) => `${entry.library}:${entry.sourceUrl}`));
  const seen = new Set<string>();
  const hints: UnversionedLibraryMatch[] = [];
  for (const resource of resources) {
    for (const rule of LIBRARY_RESOURCE_HINTS) {
      if (!rule.pattern.test(resource.url) || versionedSources.has(`${rule.library}:${resource.url}`)) continue;
      const key = `${rule.library}:${resource.url}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hints.push({ library: rule.library, sourceUrl: resource.url });
    }
  }
  return hints;
}
