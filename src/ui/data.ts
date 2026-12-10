import { getDatabase } from "./db.ts";
import { analyseExposure } from "../core/exposure/detect.ts";
import { saveArtifacts } from "../core/db/artifactRepository.ts";
import {
  createProject,
  createTarget,
  startSession,
  recordScopeDecision,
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
      configuration: { source: "ui" },
    });

    for (const check of result.checks) {
      await recordScopeDecision(db, dbSession.session_id, {
        record: check.record,
        addresses: check.addresses,
      });
    }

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

    await finishSession(db, dbSession.session_id, result.error === null ? "complete" : "failed");
    return dbSession.session_id;
  } catch (error) {
    console.warn("Mapper could not save the scan to the database.", error);
    return null;
  }
}
