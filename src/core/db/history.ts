/**
 * Historical comparison (Section 15, Phase 9).
 *
 * A snapshot stores the route, resource, technology and finding names of one
 * session. A diff compares two snapshots of the same target.
 */

import { detectTechnologies } from "../technology/detect.ts";
import { loadSessionArtifacts } from "./artifactRepository.ts";
import type { Database } from "./migrate.ts";

export interface SnapshotArtifactSet {
  routes: string[];
  resources: string[];
  technologies: string[];
  findings: string[];
  components?: string[];
  headerGrade?: string | null;
  tlsValidTo?: string | null;
  trackers?: string[];
  endpoints?: string[];
  serviceWorkers?: string[];
  cookieAttributes?: string[];
  resourceHashes?: Record<string, string>;
  endpointSchemas?: Record<string, string>;
  findingSeverity?: Record<string, string>;
}

export interface SnapshotDiff {
  addedRoutes: string[];
  removedRoutes: string[];
  addedResources: string[];
  removedResources: string[];
  addedTechnologies: string[];
  removedTechnologies: string[];
  addedFindings: string[];
  removedFindings: string[];
  addedComponents: string[];
  removedComponents: string[];
  headerGradeChanged?: { before: string | null; after: string | null } | null;
  tlsValidToChanged?: { before: string | null; after: string | null } | null;
  addedTrackers?: string[];
  removedTrackers?: string[];
  addedEndpoints?: string[];
  removedEndpoints?: string[];
  addedServiceWorkers?: string[];
  removedServiceWorkers?: string[];
  addedCookieAttributes?: string[];
  removedCookieAttributes?: string[];
  changedResources?: Array<{ url: string; before: string; after: string }>;
  changedEndpointSchemas?: Array<{ endpoint: string; before: string; after: string }>;
  changedFindingSeverity?: Array<{ finding: string; before: string; after: string }>;
}

export interface SnapshotRow {
  snapshot_id: string;
  target_id: string;
  session_id: string | null;
  snapshot_timestamp: string | Date;
  snapshot_reference: SnapshotArtifactSet;
}

function difference(after: readonly string[], before: readonly string[]): string[] {
  const set = new Set(before);
  return [...new Set(after.filter((entry) => !set.has(entry)))].sort();
}

export function diffSnapshots(before: SnapshotArtifactSet, after: SnapshotArtifactSet): SnapshotDiff {
  const beforeGrade = before.headerGrade ?? null;
  const afterGrade = after.headerGrade ?? null;
  const beforeTls = before.tlsValidTo ?? null;
  const afterTls = after.tlsValidTo ?? null;
  const changedResources = Object.keys(before.resourceHashes ?? {}).flatMap((url) => {
    const oldHash = before.resourceHashes?.[url];
    const newHash = after.resourceHashes?.[url];
    return oldHash && newHash && oldHash !== newHash ? [{ url, before: oldHash, after: newHash }] : [];
  }).sort((a, b) => a.url.localeCompare(b.url));
  const changedEndpointSchemas = Object.keys(before.endpointSchemas ?? {}).flatMap((endpoint) => {
    const oldSchema = before.endpointSchemas?.[endpoint];
    const newSchema = after.endpointSchemas?.[endpoint];
    return oldSchema && newSchema && oldSchema !== newSchema ? [{ endpoint, before: oldSchema, after: newSchema }] : [];
  }).sort((a, b) => a.endpoint.localeCompare(b.endpoint));
  const changedFindingSeverity = Object.keys(before.findingSeverity ?? {}).flatMap((finding) => {
    const oldSeverity = before.findingSeverity?.[finding];
    const newSeverity = after.findingSeverity?.[finding];
    return oldSeverity && newSeverity && oldSeverity !== newSeverity ? [{ finding, before: oldSeverity, after: newSeverity }] : [];
  }).sort((a, b) => a.finding.localeCompare(b.finding));
  return {
    addedRoutes: difference(after.routes, before.routes),
    removedRoutes: difference(before.routes, after.routes),
    addedResources: difference(after.resources, before.resources),
    removedResources: difference(before.resources, after.resources),
    addedTechnologies: difference(after.technologies, before.technologies),
    removedTechnologies: difference(before.technologies, after.technologies),
    addedFindings: difference(after.findings, before.findings),
    removedFindings: difference(before.findings, after.findings),
    addedComponents: difference(after.components ?? [], before.components ?? []),
    removedComponents: difference(before.components ?? [], after.components ?? []),
    headerGradeChanged: beforeGrade !== afterGrade ? { before: beforeGrade, after: afterGrade } : null,
    tlsValidToChanged: beforeTls !== afterTls ? { before: beforeTls, after: afterTls } : null,
    addedTrackers: difference(after.trackers ?? [], before.trackers ?? []),
    removedTrackers: difference(before.trackers ?? [], after.trackers ?? []),
    addedEndpoints: difference(after.endpoints ?? [], before.endpoints ?? []),
    removedEndpoints: difference(before.endpoints ?? [], after.endpoints ?? []),
    addedServiceWorkers: difference(after.serviceWorkers ?? [], before.serviceWorkers ?? []),
    removedServiceWorkers: difference(before.serviceWorkers ?? [], after.serviceWorkers ?? []),
    addedCookieAttributes: difference(after.cookieAttributes ?? [], before.cookieAttributes ?? []),
    removedCookieAttributes: difference(before.cookieAttributes ?? [], after.cookieAttributes ?? []),
    changedResources,
    changedEndpointSchemas,
    changedFindingSeverity,
  };
}

export async function saveArtifactSnapshot(db: Database, sessionId: string): Promise<SnapshotRow> {
  const artifacts = await loadSessionArtifacts(db, sessionId);
  const techs = detectTechnologies({
    resources: artifacts.resources.map((r) => ({ url: r.url })),
  });
  const reference: SnapshotArtifactSet = {
    routes: [...new Set(artifacts.routes.map((route) => route.path))].sort(),
    resources: [...new Set(artifacts.resources.map((resource) => resource.url))].sort(),
    technologies: [...new Set(techs.map((t) => t.name))].sort(),
    findings: [...new Set(artifacts.findings.map((finding) => finding.title))].sort(),
    components: [...new Set(artifacts.components.map((c) => c.name))].sort(),
    trackers: [...new Set(artifacts.trackers.map((tracker) => `${tracker.name} (${tracker.category})`))].sort(),
    endpoints: [...new Set(artifacts.endpoints.map((endpoint) => `${endpoint.method.toUpperCase()} ${endpoint.url} [${endpoint.kind}]`))].sort(),
    serviceWorkers: [...new Set(artifacts.serviceWorkers.map((worker) => `${worker.targetUrl ?? worker.scriptUrl} [${worker.scope ?? "browser default"}]`))].sort(),
    cookieAttributes: [...new Set(artifacts.cookieAttributes.map((cookie) => `${cookie.route} ${cookie.name} [Secure=${cookie.secure}; HttpOnly=${cookie.httpOnly}; SameSite=${cookie.sameSite ?? "not set"}]`))].sort(),
    resourceHashes: Object.fromEntries(artifacts.resources.filter((resource) => resource.sha256).map((resource) => [resource.url, resource.sha256 as string])),
    endpointSchemas: Object.fromEntries(artifacts.endpoints.map((endpoint) => {
      const name = `${endpoint.method.toUpperCase()} ${endpoint.url} [${endpoint.kind}]`;
      const schema = JSON.stringify({ parameters: endpoint.parameters ?? [], requestBody: endpoint.requestBody ?? null, formBehavior: endpoint.formBehavior ?? null });
      return [name, schema];
    })),
    findingSeverity: Object.fromEntries(artifacts.findings.map((finding) => [finding.title, finding.severity])),
  };

  const result = await db.query<SnapshotRow>(
    `insert into recon_snapshot (target_id, session_id, snapshot_reference)
     select target_id, session_id, $2::jsonb from recon_session where session_id = $1
     returning snapshot_id, target_id, session_id, snapshot_timestamp, snapshot_reference`,
    [sessionId, JSON.stringify(reference)],
  );

  return result.rows[0];
}

export async function compareSessionSnapshots(
  db: Database,
  beforeSessionId: string,
  afterSessionId: string,
): Promise<SnapshotDiff> {
  const before = await saveArtifactSnapshot(db, beforeSessionId);
  const after = await saveArtifactSnapshot(db, afterSessionId);
  return diffSnapshots(before.snapshot_reference, after.snapshot_reference);
}
