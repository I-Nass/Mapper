/**
 * Role-to-Role & Multi-Target comparison helpers.
 */

import type { CrawlResult } from "../discovery/crawler.ts";

export interface RoleComparison {
  labelA: string;
  labelB: string;
  onlyInA: { routes: string[]; endpoints: string[]; findings: string[] };
  onlyInB: { routes: string[]; endpoints: string[]; findings: string[] };
  sharedRoutes: string[];
  /** Routes/endpoints present in both roles that match privileged patterns (e.g. /admin, /internal, :id). */
  privilegedOverlap: string[];
}

function diffSets(a: readonly string[], b: readonly string[]): { onlyA: string[]; onlyB: string[]; shared: string[] } {
  const setA = new Set(a);
  const setB = new Set(b);
  return {
    onlyA: [...setA].filter((x) => !setB.has(x)).sort(),
    onlyB: [...setB].filter((x) => !setA.has(x)).sort(),
    shared: [...setA].filter((x) => setB.has(x)).sort(),
  };
}

export function compareRoleSessions(
  labelA: string,
  crawlA: CrawlResult,
  labelB: string,
  crawlB: CrawlResult,
): RoleComparison {
  const routes = diffSets(
    crawlA.routes.map((r) => r.path),
    crawlB.routes.map((r) => r.path),
  );
  const endpoints = diffSets(
    (crawlA.endpoints ?? []).map((e) => `${e.method} ${e.url}`),
    (crawlB.endpoints ?? []).map((e) => `${e.method} ${e.url}`),
  );
  const findings = diffSets(
    crawlA.findings.map((f) => f.title),
    crawlB.findings.map((f) => f.title),
  );

  const privilegedPattern = /\/(?:admin|staff|internal|debug|manage|settings|users\/\d+|users\/:id)/i;
  const privilegedOverlap = [...routes.shared, ...endpoints.shared].filter((item) => privilegedPattern.test(item));

  return {
    labelA,
    labelB,
    onlyInA: { routes: routes.onlyA, endpoints: endpoints.onlyA, findings: findings.onlyA },
    onlyInB: { routes: routes.onlyB, endpoints: endpoints.onlyB, findings: findings.onlyB },
    sharedRoutes: routes.shared,
    privilegedOverlap,
  };
}
