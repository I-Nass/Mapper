/**
 * Discovery artifact repository (Section 11.2, Phase 2).
 *
 * Writes the crawler output to the route, resource, component, relationship,
 * finding and evidence tables. All rows belong to one session.
 */

import type { CrawlResult } from "../discovery/crawler.ts";
import type { DiscoveredEndpoint } from "../discovery/parseEndpoints.ts";
import type { TrackerMatch } from "../discovery/parseJsAdvanced.ts";
import type { CookieAttributeObservation, ClientHintObservation } from "../discovery/observations.ts";
import type { ServiceWorkerRegistrationEvidence } from "../discovery/serviceWorkers.ts";
import type { Database } from "./migrate.ts";

export interface StoredRoute {
  path: string;
  depth: number;
  parent_path: string | null;
  observed: boolean;
  confidence: string;
  source: string;
}

export interface StoredResource {
  url: string;
  kind: string;
  content_type: string | null;
  bytes: number | null;
  sha256: string | null;
}

export interface StoredComponent {
  name: string;
  origin: string;
  confidence: string;
}

export interface StoredRelationship {
  from_ref: string;
  to_ref: string;
  kind: string;
  evidence: string | null;
}

export type FindingStatus = "open" | "verified" | "false-positive";

export interface StoredFinding {
  finding_id?: string;
  category: string;
  severity: string;
  title: string;
  detail: string | null;
  evidence: string | null;
  redacted: boolean;
  reveal: string | null;
  status?: FindingStatus;
  source_url?: string | null;
  line?: number | null;
  column_num?: number | null;
  note?: string | null;
}

export interface SessionArtifacts {
  routes: StoredRoute[];
  resources: StoredResource[];
  components: StoredComponent[];
  findings: StoredFinding[];
  endpoints: DiscoveredEndpoint[];
  trackers: TrackerMatch[];
  serviceWorkers: ServiceWorkerRegistrationEvidence[];
  cookieAttributes: CookieAttributeObservation[];
  clientHintObservation?: ClientHintObservation;
  relationships?: StoredRelationship[];
}

export interface SavedArtifacts {
  routes: number;
  resources: number;
  components: number;
  relationships: number;
  findings: number;
  evidence: number;
  endpoints: number;
  trackers: number;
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
      `insert into finding (session_id, category, severity, title, detail, evidence, redacted, reveal, source_url, line, column_num, note)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        sessionId,
        finding.category,
        finding.severity,
        finding.title,
        finding.detail,
        finding.evidence,
        finding.redacted,
        finding.reveal,
        finding.sourceUrl ?? null,
        finding.line ?? null,
        finding.column ?? null,
        finding.note ?? null,
      ],
    );
  }

  for (const endpoint of result.endpoints ?? []) {
    await db.query(
      `insert into discovered_endpoint (session_id, url, method, kind, source_url, evidence, parameters, request_body, form_behavior)
       values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb)`,
      [sessionId, endpoint.url, endpoint.method, endpoint.kind, endpoint.sourceUrl, endpoint.evidence,
        JSON.stringify(endpoint.parameters ?? []), endpoint.requestBody === undefined ? null : JSON.stringify(endpoint.requestBody),
        endpoint.formBehavior === undefined ? null : JSON.stringify(endpoint.formBehavior)],
    );
  }

  for (const tracker of result.trackers ?? []) {
    await db.query(
      `insert into third_party_tracker (session_id, name, category, evidence, source_url, line, matched_text, context, confidence)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [sessionId, tracker.name, tracker.category, tracker.evidence, tracker.sourceUrl, tracker.line ?? null,
        tracker.matchedText ?? null, tracker.context ?? null, tracker.confidence ?? null],
    );
  }

  await db.query(
    `insert into scan_inventory (session_id, service_workers, cookie_attributes, client_hint_observation)
     values ($1, $2::jsonb, $3::jsonb, $4::jsonb)
     on conflict (session_id) do update set service_workers = excluded.service_workers,
       cookie_attributes = excluded.cookie_attributes, client_hint_observation = excluded.client_hint_observation`,
    [sessionId, JSON.stringify(result.serviceWorkers ?? []), JSON.stringify(result.cookieAttributes ?? []),
      result.clientHintObservation === undefined ? null : JSON.stringify(result.clientHintObservation)],
  );

  return {
    routes: result.routes.length,
    resources: result.resources.length,
    components: result.components.length,
    relationships: result.relationships.length,
    findings: result.findings.length,
    evidence: 0,
    endpoints: result.endpoints?.length ?? 0,
    trackers: result.trackers?.length ?? 0,
  };
}

export async function loadSessionArtifacts(db: Database, sessionId: string): Promise<SessionArtifacts> {
  const routes = await db.query<StoredRoute>(
    `select path, depth, parent_path, observed, confidence, source
       from route where session_id = $1 order by depth asc, path asc`,
    [sessionId],
  );
  const resources = await db.query<StoredResource>(
    `select url, kind, content_type, bytes, sha256
       from resource where session_id = $1 order by kind asc, url asc`,
    [sessionId],
  );
  const components = await db.query<StoredComponent>(
    `select name, origin, confidence from component where session_id = $1 order by name asc`,
    [sessionId],
  );
  const findings = await db.query<StoredFinding>(
    `select finding_id, category, severity, title, detail, evidence, redacted, reveal, status, source_url, line, column_num, note
       from finding where session_id = $1
       order by case severity when 'high' then 4 when 'medium' then 3 when 'low' then 2 else 1 end desc, title asc`,
    [sessionId],
  );
  const endpoints = await db.query<DiscoveredEndpoint>(
    `select url, method, kind, source_url as "sourceUrl", evidence, parameters, request_body as "requestBody", form_behavior as "formBehavior"
       from discovered_endpoint where session_id = $1 order by kind asc, method asc, url asc`,
    [sessionId],
  );
  const trackers = await db.query<TrackerMatch>(
    `select name, category, evidence, source_url as "sourceUrl", line, matched_text as "matchedText", context, confidence
       from third_party_tracker where session_id = $1 order by name asc, source_url asc`,
    [sessionId],
  );
  const relationships = await db.query<StoredRelationship>(
    `select from_ref, to_ref, kind, evidence from resource_relationship where session_id = $1 order by from_ref, to_ref, kind`,
    [sessionId],
  );
  const inventory = await db.query<{
    service_workers: ServiceWorkerRegistrationEvidence[];
    cookie_attributes: CookieAttributeObservation[];
    client_hint_observation: ClientHintObservation | null;
  }>(`select service_workers, cookie_attributes, client_hint_observation from scan_inventory where session_id = $1`, [sessionId]);

  return {
    routes: routes.rows,
    resources: resources.rows,
    components: components.rows,
    findings: findings.rows,
    endpoints: endpoints.rows,
    trackers: trackers.rows,
    serviceWorkers: inventory.rows[0]?.service_workers ?? [],
    cookieAttributes: inventory.rows[0]?.cookie_attributes ?? [],
    clientHintObservation: inventory.rows[0]?.client_hint_observation ?? undefined,
    relationships: relationships.rows,
  };
}

export async function updateFindingStatus(
  db: Database,
  sessionId: string,
  title: string,
  evidence: string | null,
  status: FindingStatus,
): Promise<void> {
  if (evidence === null) {
    await db.query(
      `update finding set status = $1 where session_id = $2 and title = $3 and evidence is null`,
      [status, sessionId, title],
    );
  } else {
    await db.query(
      `update finding set status = $1 where session_id = $2 and title = $3 and evidence = $4`,
      [status, sessionId, title, evidence],
    );
  }
}

export async function updateFindingNote(
  db: Database,
  sessionId: string,
  title: string,
  evidence: string | null,
  note: string,
): Promise<void> {
  if (evidence === null) {
    await db.query(
      `update finding set note = $1 where session_id = $2 and title = $3 and evidence is null`,
      [note, sessionId, title],
    );
  } else {
    await db.query(
      `update finding set note = $1 where session_id = $2 and title = $3 and evidence = $4`,
      [note, sessionId, title, evidence],
    );
  }
}

export interface FrontierEntry {
  url: string;
  depth: number;
  parentPath: string | null;
}

export async function saveCrawlFrontier(
  db: Database,
  sessionId: string,
  targetUrl: string,
  queue: readonly FrontierEntry[],
): Promise<void> {
  await db.query(
    `insert into crawl_frontier (session_id, target_url, queue_json, updated_at)
     values ($1, $2, $3::jsonb, now())
     on conflict (session_id) do update
       set target_url = excluded.target_url,
           queue_json = excluded.queue_json,
           updated_at = now()`,
    [sessionId, targetUrl, JSON.stringify(queue)],
  );
}

export async function loadCrawlFrontier(
  db: Database,
  sessionId: string,
): Promise<{ targetUrl: string; queue: FrontierEntry[] } | null> {
  const res = await db.query<{ target_url: string; queue_json: FrontierEntry[] }>(
    `select target_url, queue_json from crawl_frontier where session_id = $1`,
    [sessionId],
  );
  const row = res.rows[0];
  if (!row) return null;
  return { targetUrl: row.target_url, queue: Array.isArray(row.queue_json) ? row.queue_json : [] };
}

export interface ScanProfileRow {
  profile_id: string;
  name: string;
  config_json: Record<string, unknown>;
  created_at: string | Date;
}

export async function saveScanProfile(
  db: Database,
  name: string,
  config: Record<string, unknown>,
): Promise<ScanProfileRow> {
  const res = await db.query<ScanProfileRow>(
    `insert into scan_profile (name, config_json)
     values ($1, $2::jsonb)
     on conflict (name) do update set config_json = excluded.config_json
     returning profile_id, name, config_json, created_at`,
    [name.trim(), JSON.stringify(config)],
  );
  return res.rows[0];
}

export async function listScanProfiles(db: Database): Promise<ScanProfileRow[]> {
  const res = await db.query<ScanProfileRow>(
    `select profile_id, name, config_json, created_at from scan_profile order by name asc`,
  );
  return res.rows;
}

export async function deleteScanProfile(db: Database, name: string): Promise<void> {
  await db.query(`delete from scan_profile where name = $1`, [name.trim()]);
}
