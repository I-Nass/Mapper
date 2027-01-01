import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openDatabase, runMigrations, schemaVersion, type Database } from "../src/core/db/index.ts";
import {
  createProject,
  createSnapshot,
  createTarget,
  exportSessionScope,
  getSession,
  getTarget,
  importSessionScope,
  listScopeDecisions,
  recordScopeDecision,
  setTargetScope,
  startSession,
} from "../src/core/db/index.ts";
import { evaluateTarget } from "../src/core/scope/policy.ts";

const LAB = { localScope: true, localScopeReason: "Home lab server, owner authorized." };

function iso(value: string | Date | null): string | null {
  if (value === null) {
    return null;
  }
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

async function freshDb(): Promise<Database> {
  const opened = await openDatabase();
  return opened.db;
}

async function seed(db: Database) {
  const project = await createProject(db, "Home lab", "Personal servers");
  const target = await createTarget(db, {
    projectId: project.project_id,
    targetUrl: "http://192.168.1.10:8080/",
    targetDomain: "192.168.1.10",
    scopeDefinition: "192.168.1.10 only",
    authorizationReference: "Owner approval, ticket 12",
    localScope: true,
    localScopeReason: "Home lab server, owner authorized.",
  });
  return { project, target };
}

test("migrations apply in order and are safe to run again", async () => {
  const opened = await openDatabase();

  assert.equal(opened.schemaVersion, 13);
  assert.deepEqual(opened.migrationsApplied, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);

  const again = await runMigrations(opened.db);
  assert.deepEqual(again, [], "a second run applies nothing");
  assert.equal(await schemaVersion(opened.db), 13);

  const tables = await opened.db.query<{ table_name: string }>(
    `select table_name from information_schema.tables where table_schema = 'public' order by table_name`,
  );
  const names = tables.rows.map((row) => row.table_name);

  for (const name of [
    "project",
    "target",
    "recon_session",
    "scope_decision",
    "recon_snapshot",
    "route",
    "resource",
    "component",
    "resource_relationship",
    "finding",
    "recon_evidence",
    "crawl_frontier",
    "scan_profile",
    "discovered_endpoint",
    "third_party_tracker",
    "schema_migration",
  ]) {
    assert.ok(names.includes(name), name);
  }

  await opened.db.close();
});

test("a new target starts with the switch off", async () => {
  const db = await freshDb();
  const project = await createProject(db, "Public work");

  const target = await createTarget(db, {
    projectId: project.project_id,
    targetUrl: "https://example.com",
    targetDomain: "example.com",
  });

  assert.equal(target.local_scope_enabled, false);
  assert.equal(target.local_scope_reason, null);
  assert.equal(target.local_scope_enabled_at, null);

  await db.close();
});

test("the database rejects a switch without a reason", async () => {
  const db = await freshDb();
  const project = await createProject(db, "Home lab");

  const base = {
    projectId: project.project_id,
    targetUrl: "http://10.0.0.5/",
    targetDomain: "10.0.0.5",
  };

  await assert.rejects(createTarget(db, { ...base, localScope: true }));
  await assert.rejects(createTarget(db, { ...base, localScope: true, localScopeReason: "short" }));

  const good = await createTarget(db, {
    ...base,
    localScope: true,
    localScopeReason: "Home lab server, owner authorized.",
  });
  assert.equal(good.local_scope_enabled, true);

  await db.close();
});

test("a session copies the switch values and the scope record", async () => {
  const db = await freshDb();
  const { target } = await seed(db);

  const record = evaluateTarget(target.target_url, LAB, new Date("2026-12-09T12:00:00.000Z"));
  assert.equal(record.allowed, true);

  const session = await startSession(db, target.target_id, { record: record.record });

  assert.equal(session.local_scope_enabled, true);
  assert.equal(session.local_scope_reason, "Home lab server, owner authorized.");
  assert.equal(session.scope_policy_version, "1.0");
  assert.equal(session.tls_verification_disabled, false);
  assert.equal(session.local_scope_record?.host, "192.168.1.10");
  assert.equal(session.local_scope_record?.addressClass, "private");

  await db.close();
});

test("a later target change does not change an old session", async () => {
  const db = await freshDb();
  const { target } = await seed(db);

  const record = evaluateTarget(target.target_url, LAB);
  const session = await startSession(db, target.target_id, { record: record.record });

  await setTargetScope(db, target.target_id, { enabled: false });

  const oldSession = await getSession(db, session.session_id);
  assert.equal(oldSession?.local_scope_enabled, true);
  assert.equal(oldSession?.local_scope_reason, "Home lab server, owner authorized.");

  const second = await startSession(db, target.target_id);
  assert.equal(second.local_scope_enabled, false);
  assert.equal(second.local_scope_reason, null);

  const updatedTarget = await getTarget(db, target.target_id);
  assert.equal(updatedTarget?.local_scope_enabled, false);
  assert.equal(updatedTarget?.local_scope_enabled_at, null);

  await db.close();
});

test("scope decisions keep the reason, the addresses and the time", async () => {
  const db = await freshDb();
  const { target } = await seed(db);
  const session = await startSession(db, target.target_id);

  const allowed = evaluateTarget("http://192.168.1.10:8080/", LAB, new Date("2026-12-09T12:00:00.000Z"));
  const blocked = evaluateTarget("http://169.254.169.254/", LAB, new Date("2026-12-09T12:00:05.000Z"));

  await recordScopeDecision(db, session.session_id, { record: allowed.record, addresses: ["192.168.1.10"] });
  await recordScopeDecision(db, session.session_id, { record: blocked.record });

  const rows = await listScopeDecisions(db, session.session_id);

  assert.equal(rows.length, 2);
  assert.equal(rows[0].decision, "allowed");
  assert.equal(rows[0].address_class, "private");
  assert.deepEqual(rows[0].addresses, ["192.168.1.10"]);
  assert.equal(rows[0].policy_version, "1.0");
  assert.equal(iso(rows[0].evaluated_at), "2026-12-09T12:00:00.000Z");

  assert.equal(rows[1].decision, "blocked");
  assert.equal(rows[1].reason, "blocked-cloud-metadata");
  assert.equal(iso(rows[1].evaluated_at), "2026-12-09T12:00:05.000Z");

  await db.close();
});

test("a snapshot keeps the scope values", async () => {
  const db = await freshDb();
  const { target } = await seed(db);

  const record = evaluateTarget(target.target_url, LAB);
  const session = await startSession(db, target.target_id, { record: record.record });

  const snapshot = await createSnapshot(db, session.session_id);

  assert.equal(snapshot.target_id, target.target_id);
  assert.equal(snapshot.session_id, session.session_id);
  assert.equal(snapshot.snapshot_reference.localScopeEnabled, true);
  assert.equal(snapshot.snapshot_reference.localScopeReason, "Home lab server, owner authorized.");
  assert.equal(snapshot.snapshot_reference.scopePolicyVersion, "1.0");

  const inner = snapshot.snapshot_reference.localScopeRecord as Record<string, unknown> | null;
  assert.equal(inner?.host, "192.168.1.10");

  await db.close();
});

test("an export keeps every value and imports into another database", async () => {
  const db = await freshDb();
  const { target } = await seed(db);

  const record = evaluateTarget(target.target_url, LAB, new Date("2026-12-09T12:00:00.000Z"));
  const session = await startSession(db, target.target_id, {
    record: record.record,
    configuration: { depth: "standard" },
  });

  await recordScopeDecision(db, session.session_id, { record: record.record, addresses: ["192.168.1.10"] });

  const exported = await exportSessionScope(db, session.session_id);

  assert.equal(exported.format, "mapper-session-scope");
  assert.equal(exported.target.localScopeEnabled, true);
  assert.equal(exported.target.localScopeReason, "Home lab server, owner authorized.");
  assert.equal(exported.session.localScopeEnabled, true);
  assert.equal(exported.session.localScopeRecord?.host, "192.168.1.10");
  assert.equal(exported.session.policyVersion, "1.0");
  assert.equal(exported.decisions.length, 1);

  const other = await freshDb();
  const project = await createProject(other, "Imported");
  const imported = await importSessionScope(other, exported, { projectId: project.project_id });

  const importedTarget = await getTarget(other, imported.targetId);
  const importedSession = await getSession(other, imported.sessionId);
  const importedDecisions = await listScopeDecisions(other, imported.sessionId);

  assert.equal(importedTarget?.local_scope_enabled, true);
  assert.equal(importedTarget?.local_scope_reason, "Home lab server, owner authorized.");
  assert.equal(iso(importedTarget?.local_scope_enabled_at ?? null), iso(target.local_scope_enabled_at));
  assert.equal(importedSession?.local_scope_enabled, true);
  assert.equal(importedSession?.local_scope_record?.host, "192.168.1.10");
  assert.equal(importedSession?.scope_policy_version, "1.0");
  assert.equal(importedSession?.tls_verification_disabled, false);
  assert.equal(importedDecisions.length, 1);
  assert.equal(importedDecisions[0].reason, "allowed-local-scope");

  await other.close();
  await db.close();
});

test("the switch state survives a restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mapper-db-"));

  try {
    const first = await openDatabase({ dataDir: dir });
    const { target } = await seed(first.db);
    const record = evaluateTarget(target.target_url, LAB);
    const session = await startSession(first.db, target.target_id, { record: record.record });
    const snapshot = await createSnapshot(first.db, session.session_id);

    await first.db.close();

    const second = await openDatabase({ dataDir: dir });
    assert.deepEqual(second.migrationsApplied, [], "a restart applies no migration");

    const targetAfter = await getTarget(second.db, target.target_id);
    const sessionAfter = await getSession(second.db, session.session_id);

    assert.equal(targetAfter?.local_scope_enabled, true);
    assert.equal(targetAfter?.local_scope_reason, "Home lab server, owner authorized.");
    assert.equal(sessionAfter?.local_scope_enabled, true);
    assert.equal(sessionAfter?.local_scope_record?.host, "192.168.1.10");

    const snapshots = await second.db.query<{ snapshot_id: string }>(
      "select snapshot_id from recon_snapshot where target_id = $1",
      [target.target_id],
    );
    assert.deepEqual(snapshots.rows.map((row) => row.snapshot_id), [snapshot.snapshot_id]);

    await second.db.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
