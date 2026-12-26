import test from "node:test";
import assert from "node:assert/strict";

import {
  compareSessionSnapshots,
  createProject,
  createTarget,
  finishSession,
  loadSessionArtifacts,
  openDatabase,
  recordScopeDecision,
  saveArtifacts,
  startSession,
} from "../src/core/db/index.ts";
import { evaluateTarget } from "../src/core/scope/policy.ts";
import { renderHtmlReport } from "../src/core/report/index.ts";
import { reportInputFromDatabase } from "../src/ui/reportAdapter.ts";
import type { SessionView } from "../src/ui/session.ts";

const LAB = { localScope: true, localScopeReason: "Home lab server, owner authorized." };

const artifacts = (routes: string[], findings = 0) => ({
  pages: [],
  routes: routes.map((path) => ({
    path,
    depth: path.split("/").filter(Boolean).length,
    parentPath: null,
    observed: true,
    source: "html-link" as const,
    confidence: "observed" as const,
  })),
  resources: [],
  components: [],
  relationships: [],
  findings: Array.from({ length: findings }, (_, index) => ({
    category: "source-map-exposure",
    severity: "medium" as const,
    title: `Finding ${index}`,
    detail: null,
    evidence: null,
    redacted: false,
    reveal: null,
  })),
  checks: [],
  blocked: [] as [],
  errors: [],
});

test("stored endpoint and tracker evidence appears in historical snapshots", async () => {
  const { db } = await openDatabase();
  try {
    const project = await createProject(db, "Deep evidence");
    const target = await createTarget(db, { projectId: project.project_id, targetUrl: "https://example.test", targetDomain: "example.test" });
    const before = await startSession(db, target.target_id);
    const after = await startSession(db, target.target_id);
    await saveArtifacts(db, before.session_id, { ...artifacts(["/"]), endpoints: [], trackers: [] });
    await saveArtifacts(db, after.session_id, {
      ...artifacts(["/"]),
      endpoints: [{ url: "/api/profile?id=:id", method: "GET", kind: "api", sourceUrl: "https://example.test/app.js", evidence: "fetch profile", parameters: [{ name: "id", location: "query", confidence: "inferred" }] }],
      trackers: [{ name: "Sentry", category: "monitoring", evidence: "Sentry browser SDK", sourceUrl: "https://example.test/app.js", line: 42, matchedText: "Sentry.init(", context: "Sentry.init(...)" }],
    });
    const stored = await loadSessionArtifacts(db, after.session_id);
    assert.equal(stored.endpoints[0]?.method, "GET");
    assert.equal(stored.endpoints[0]?.parameters?.[0]?.name, "id");
    assert.equal(stored.trackers[0]?.name, "Sentry");
    const report = renderHtmlReport(reportInputFromDatabase(sessionView(target.target_url, after.session_id), { decisions: [], artifacts: stored }));
    assert.ok(report.includes("/api/profile?id=:id"));
    assert.ok(report.includes("Sentry"));
    const diff = await compareSessionSnapshots(db, before.session_id, after.session_id);
    assert.deepEqual(diff.addedEndpoints, ["GET /api/profile?id=:id [api]"]);
    assert.deepEqual(diff.addedTrackers, ["Sentry (monitoring)"]);
  } finally {
    await db.close();
  }
});

function sessionView(targetUrl: string, sessionId: string): SessionView {
  return {
    sessionId,
    targetUrl,
    localScopeEnabled: true,
    localScopeReason: LAB.localScopeReason,
    policyVersion: "1.0",
    addressClass: "loopback",
    startedAt: "2026-12-10T10:00:00.000Z",
  };
}

test("a report from a stored session lists each decision row", async () => {
  const opened = await openDatabase();
  const db = opened.db;

  try {
    const project = await createProject(db, "History project");
    const target = await createTarget(db, {
      projectId: project.project_id,
      targetUrl: "http://127.0.0.1:8080/",
      targetDomain: "127.0.0.1",
      localScope: true,
      localScopeReason: LAB.localScopeReason,
    });
    const session = await startSession(db, target.target_id);
    const record = evaluateTarget(target.target_url, LAB);

    await recordScopeDecision(db, session.session_id, { record: record.record, addresses: ["127.0.0.1"] });
    await saveArtifacts(db, session.session_id, artifacts(["/", "/user", "/user/profile"], 1));
    await finishSession(db, session.session_id, "complete");

    const stored = {
      decisions: await db.query<import("../src/core/db/index.ts").ScopeDecisionRow>(
        `select decision_id, session_id, url, host, host_kind, address_class, addresses, decision,
                reason, dns_required, warnings, policy_version, evaluated_at
           from scope_decision where session_id = $1 order by evaluated_at asc`,
        [session.session_id],
      ),
      artifacts: await loadSessionArtifacts(db, session.session_id),
    };

    const input = reportInputFromDatabase(
      sessionView(target.target_url, session.session_id),
      { decisions: stored.decisions.rows, artifacts: stored.artifacts },
    );
    const html = renderHtmlReport(input);

    assert.equal(input.decisions?.length, 1);
    assert.ok(html.includes("allowed-local-scope"));
    assert.ok(html.includes("/user/profile"));
    assert.ok(html.includes("Finding 0"));
  } finally {
    await db.close();
  }
});

test("a redacted finding keeps its reveal, and the report stays redacted", async () => {
  const opened = await openDatabase();
  const db = opened.db;
  const secret = "AIza" + "B".repeat(35);

  try {
    const project = await createProject(db, "Reveal project");
    const target = await createTarget(db, {
      projectId: project.project_id,
      targetUrl: "http://127.0.0.1:8080/",
      targetDomain: "127.0.0.1",
      localScope: true,
      localScopeReason: LAB.localScopeReason,
    });
    const session = await startSession(db, target.target_id);

    await saveArtifacts(db, session.session_id, {
      ...artifacts(["/"]),
      findings: [
        {
          category: "secret-like",
          severity: "high" as const,
          title: "Possible Google API key",
          detail: "A string looks like a credential.",
          evidence: "[redacted:deadbeef]",
          redacted: true,
          reveal: secret,
        },
      ],
    });
    await finishSession(db, session.session_id, "complete");

    const stored = await loadSessionArtifacts(db, session.session_id);
    assert.equal(stored.findings[0].reveal, secret);

    const input = reportInputFromDatabase(sessionView(target.target_url, session.session_id), {
      decisions: [],
      artifacts: stored,
    });
    const html = renderHtmlReport(input);
    assert.ok(html.includes("[redacted:deadbeef]"));
    assert.ok(!html.includes(secret));
  } finally {
    await db.close();
  }
});

test("comparing two snapshots lists added and removed routes", async () => {
  const opened = await openDatabase();
  const db = opened.db;

  try {
    const project = await createProject(db, "History project");
    const target = await createTarget(db, {
      projectId: project.project_id,
      targetUrl: "http://127.0.0.1:8080/",
      targetDomain: "127.0.0.1",
      localScope: true,
      localScopeReason: LAB.localScopeReason,
    });
    const before = await startSession(db, target.target_id);
    const after = await startSession(db, target.target_id);

    await saveArtifacts(db, before.session_id, artifacts(["/", "/old"]));
    await saveArtifacts(db, after.session_id, artifacts(["/", "/new"]));

    const diff = await compareSessionSnapshots(db, before.session_id, after.session_id);

    assert.deepEqual(diff.addedRoutes, ["/new"]);
    assert.deepEqual(diff.removedRoutes, ["/old"]);
  } finally {
    await db.close();
  }
});
