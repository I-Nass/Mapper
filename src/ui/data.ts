import { getDatabase } from "./db.ts";
import { analyseExposure } from "../core/exposure/detect.ts";
import { loadSessionArtifacts, saveArtifacts } from "../core/db/artifactRepository.ts";
import type {
  CrawlResult,
  DiscoveredComponent,
  DiscoveredFinding,
  DiscoveredResource,
  DiscoveredRoute,
  RouteConfidence,
} from "../core/discovery/crawler.ts";
import { renderingModels, summariseRendering, type RenderingModel } from "../core/rendering/classify.ts";
import {
  createProject,
  createTarget,
  getSession,
  startSession,
  recordScopeDecision,
  setSessionRendering,
  finishSession,
} from "../core/db/scopeRepository.ts";
import type { ScanResult } from "../core/scan/index.ts";
import type { SessionView } from "./session.ts";

const PROJECT_KEY = "mapper.projectId";

async function projectIdFor(storage: Storage | null): Promise<string> {
  const cached = storage?.getItem(PROJECT_KEY) ?? null;
  if (cached !== null) {
    return cached;
  }
  const db = await getDatabase();
  const project = await createProject(db, "Default project", "Created by Mapper");
  storage?.setItem(PROJECT_KEY, project.project_id);
  return project.project_id;
}

/** Save one scan to the database. Failures are logged and ignored. */
export async function persistScan(
  session: SessionView,
  result: ScanResult,
  storage: Storage | null,
  authenticated = false,
  crawl: CrawlResult | null = null,
): Promise<string | null> {
  try {
    const db = await getDatabase();
    const projectId = await projectIdFor(storage);
    const url = new URL(session.targetUrl);
    const target = await createTarget(db, {
      projectId,
      targetUrl: session.targetUrl,
      targetDomain: url.hostname,
      localScope: session.localScopeEnabled,
      localScopeReason: session.localScopeReason,
      localScopeEnabledAt:
        session.localScopeEnabledAt === null || session.localScopeEnabledAt === undefined
          ? null
          : new Date(session.localScopeEnabledAt),
    });

    const dbSession = await startSession(db, target.target_id, {
      sessionType: authenticated ? "authenticated" : "unauthenticated",
      configuration: {
        source: "ui",
        captureCoverage: crawl?.coverage ?? null,
        roleProfileName: session.roleProfileName ?? null,
        scanLabel: session.scanLabel ?? null,
        roleKeywords: session.roleKeywords ?? [],
        parentSessionId: session.parentSessionId ?? null,
      },
    });

    const decisions = [
      ...result.checks.map((check) => ({ record: check.record, addresses: check.addresses })),
      ...(crawl?.checks ?? []).map((check) => ({ record: check.record, addresses: check.addresses })),
    ];
    for (const decision of decisions) {
      await recordScopeDecision(db, dbSession.session_id, decision);
    }

    if (crawl !== null) {
      await saveArtifacts(db, dbSession.session_id, crawl);
    } else {
      const findings = analyseExposure({
        resources: result.resources.map((resource) => ({ url: resource.url, kind: resource.kind })),
        bodies: new Map([[result.finalUrl, result.html]]),
      });
      if (findings.length > 0) {
        await saveArtifacts(db, dbSession.session_id, {
          pages: [],
          routes: [],
          resources: [],
          components: [],
          relationships: [],
          findings,
          checks: [],
          blocked: [],
          errors: [],
        });
      }
    }

    await finishSession(db, dbSession.session_id, result.error === null ? "complete" : "failed");
    if (crawl !== null && crawl.rendering !== undefined) {
      await setSessionRendering(db, dbSession.session_id, crawl.rendering.summary.model);
    }
    return dbSession.session_id;
  } catch (error) {
    console.warn("Mapper could not save the scan to the database.", error);
    return null;
  }
}

const RESOURCE_KINDS = new Set<DiscoveredResource["kind"]>([
  "html",
  "css",
  "js",
  "image",
  "font",
  "manifest",
  "sourcemap",
  "other",
]);
const ROUTE_SOURCES = new Set<DiscoveredRoute["source"]>([
  "html-link",
  "js-route",
  "manifest",
  "browser",
  "robots",
  "sitemap",
]);
const CONFIDENCES = new Set<RouteConfidence>(["observed", "reconstructed", "partial", "inferred", "unavailable"]);
const COMPONENT_ORIGINS = new Set<DiscoveredComponent["origin"]>(["js-identifier", "css-class", "html-element"]);
const SEVERITIES = new Set<DiscoveredFinding["severity"]>(["info", "low", "medium", "high"]);

function pick<T extends string>(allowed: Set<T>, value: string, fallback: T): T {
  return allowed.has(value as T) ? (value as T) : fallback;
}

function storedRenderingModel(value: string | null): RenderingModel | null {
  if (value === null) {
    return null;
  }
  return (renderingModels() as readonly string[]).includes(value) ? (value as RenderingModel) : null;
}

/**
 * Rebuild the crawl result for a session that was saved earlier, so Structure,
 * Resources, Findings and the reconstruction views are not blank when the
 * operator opens it from Scan History. Text bodies are not stored, so the
 * reconstruction fetches the selected route on demand instead.
 */
export async function loadPersistedScan(entry: SessionView): Promise<CrawlResult | null> {
  const dbSessionId = entry.dbSessionId ?? null;
  if (dbSessionId === null) {
    return null;
  }
  try {
    const db = await getDatabase();
    const session = await getSession(db, dbSessionId);
    if (session === null) {
      return null;
    }
    const artifacts = await loadSessionArtifacts(db, dbSessionId);

    const urlFor = (path: string): string => {
      try {
        return new URL(path, entry.targetUrl).toString();
      } catch {
        return path;
      }
    };

    const routes: DiscoveredRoute[] = artifacts.routes.map((row) => ({
      path: row.path,
      depth: row.depth,
      parentPath: row.parent_path,
      observed: row.observed === true,
      source: pick(ROUTE_SOURCES, row.source, "html-link"),
      confidence: pick(CONFIDENCES, row.confidence, "inferred"),
    }));

    const resources: DiscoveredResource[] = artifacts.resources.map((row) => ({
      url: row.url,
      kind: pick(RESOURCE_KINDS, row.kind, "other"),
      contentType: row.content_type,
      bytes: row.bytes,
      sha256: row.sha256,
    }));

    const components: DiscoveredComponent[] = artifacts.components.map((row) => ({
      name: row.name,
      origin: pick(COMPONENT_ORIGINS, row.origin, "html-element"),
      sourceResourceUrl: null,
      confidence: pick(CONFIDENCES, row.confidence, "inferred"),
    }));

    const findings: DiscoveredFinding[] = artifacts.findings.map((row) => ({
      category: row.category,
      severity: pick(SEVERITIES, row.severity, "info"),
      title: row.title,
      detail: row.detail,
      evidence: row.evidence,
      redacted: row.redacted === true,
      reveal: row.reveal,
      status: row.status ?? "open",
      sourceUrl: row.source_url ?? null,
      line: row.line ?? null,
      column: row.column_num ?? null,
      note: row.note ?? null,
    }));

    const pages: CrawlResult["pages"] = routes
      .filter((route) => route.observed)
      .map((route) => ({ url: urlFor(route.path), status: 0, title: null, depth: route.depth }));

    const model = storedRenderingModel(session.rendering_classification);
    const rendering: CrawlResult["rendering"] =
      model === null
        ? undefined
        : {
            summary: summariseRendering({
              "/": { model, confidence: "inferred", evidence: ["Reloaded from the stored session."], hydrationMarkers: [] },
            }),
            routes: {},
            dynamic: false,
          };

    return {
      coverage: (() => {
        const config = session.scan_configuration as { captureCoverage?: CrawlResult["coverage"] } | null;
        return config?.captureCoverage;
      })(),
      pages,
      routes,
      resources,
      components,
      relationships: (artifacts.relationships ?? []).map((relationship) => ({ fromRef: relationship.from_ref, toRef: relationship.to_ref, kind: relationship.kind, evidence: relationship.evidence })),
      findings,
      checks: [],
      blocked: [],
      errors: [],
      endpoints: artifacts.endpoints,
      trackers: artifacts.trackers,
      serviceWorkers: artifacts.serviceWorkers,
      cookieAttributes: artifacts.cookieAttributes,
      clientHintObservation: artifacts.clientHintObservation,
      rendering,
    };
  } catch (error) {
    console.warn("Mapper could not reload the stored scan.", error);
    return null;
  }
}
