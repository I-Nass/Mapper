/**
 * Discovery artifact repository (Section 11.2, Phase 2).
 *
 * Writes the crawler output to the route, resource, component, relationship,
 * finding and evidence tables. All rows belong to one session.
 */

import type { CrawlResult } from "../discovery/crawler.ts";
import type { Database } from "./migrate.ts";

export interface SavedArtifacts {
  routes: number;
  resources: number;
  components: number;
  relationships: number;
  findings: number;
  evidence: number;
}

export async function saveArtifacts(
  db: Database,
  sessionId: string,
  result: CrawlResult,
): Promise<SavedArtifacts> {
  const resourceIds = new Map<string, string>();

  for (const resource of result.resources) {
    const inserted = await db.query<{ resource_id: string }>(
      `insert into resource (session_id, url, kind, content_type, bytes, sha256)
       values ($1, $2, $3, $4, $5, $6)
       returning resource_id`,
      [sessionId, resource.url, resource.kind, resource.contentType, resource.bytes, resource.sha256],
    );
    resourceIds.set(resource.url, inserted.rows[0].resource_id);
  }

  for (const route of result.routes) {
    await db.query(
      `insert into route (session_id, path, depth, parent_path, observed, confidence, source)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [sessionId, route.path, route.depth, route.parentPath, route.observed, route.confidence, route.source],
    );
  }

  for (const component of result.components) {
    const sourceResourceId =
      component.sourceResourceUrl === null ? null : (resourceIds.get(component.sourceResourceUrl) ?? null);
    await db.query(
      `insert into component (session_id, name, origin, source_resource_id, confidence)
       values ($1, $2, $3, $4, $5)`,
      [sessionId, component.name, component.origin, sourceResourceId, component.confidence],
    );
  }

  for (const relationship of result.relationships) {
    await db.query(
      `insert into resource_relationship (session_id, from_ref, to_ref, kind, evidence)
       values ($1, $2, $3, $4, $5)`,
      [sessionId, relationship.fromRef, relationship.toRef, relationship.kind, relationship.evidence],
    );
  }

  for (const finding of result.findings) {
    await db.query(
      `insert into finding (session_id, category, severity, title, detail, evidence, redacted)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [sessionId, finding.category, finding.severity, finding.title, finding.detail, finding.evidence, finding.redacted],
    );
  }

  return {
    routes: result.routes.length,
    resources: result.resources.length,
    components: result.components.length,
    relationships: result.relationships.length,
    findings: result.findings.length,
    evidence: 0,
  };
}
