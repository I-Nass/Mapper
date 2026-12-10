/**
 * Historical comparison (Section 15, Phase 9).
 *
 * A snapshot stores the route, resource, technology and finding names of one
 * session. A diff compares two snapshots of the same target.
 */

import { loadSessionArtifacts } from "./artifactRepository.ts";
import type { Database } from "./migrate.ts";

export interface SnapshotArtifactSet {
  routes: string[];
  resources: string[];
  technologies: string[];
  findings: string[];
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
  return {
    addedRoutes: difference(after.routes, before.routes),
    removedRoutes: difference(before.routes, after.routes),
    addedResources: difference(after.resources, before.resources),
    removedResources: difference(before.resources, after.resources),
    addedTechnologies: difference(after.technologies, before.technologies),
    removedTechnologies: difference(before.technologies, after.technologies),
    addedFindings: difference(after.findings, before.findings),
    removedFindings: difference(before.findings, after.findings),
  };
}

export async function saveArtifactSnapshot(db: Database, sessionId: string): Promise<SnapshotRow> {
  const artifacts = await loadSessionArtifacts(db, sessionId);
  const reference: SnapshotArtifactSet = {
    routes: [...new Set(artifacts.routes.map((route) => route.path))].sort(),
    resources: [...new Set(artifacts.resources.map((resource) => resource.url))].sort(),
    technologies: [],
    findings: [...new Set(artifacts.findings.map((finding) => finding.title))].sort(),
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
