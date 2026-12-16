/**
 * Local scope repository (Section 25.6, Phase 3).
 *
 * Rules that this module keeps:
 *   - The switch is off for each new target.
 *   - The switch needs a reason of 10 characters or more (database check).
 *   - A session copies the target values at start, and keeps them.
 *   - Every block and every allow can be stored as a decision row.
 *   - A snapshot keeps the values as they were.
 */

import type { GuardCheck } from "../net/guard.ts";
import type { ScopeRecord } from "../scope/policy.ts";
import type { Database } from "./migrate.ts";

export interface ProjectRow {
  project_id: string;
  project_name: string;
  description: string | null;
  created_at: string | Date;
  updated_at: string | Date;
}

export interface TargetRow {
  target_id: string;
  project_id: string;
  target_url: string;
  target_domain: string;
  scope_definition: string | null;
  authorization_reference: string | null;
  local_scope_enabled: boolean;
  local_scope_reason: string | null;
  local_scope_enabled_at: string | Date | null;
  created_at: string | Date;
}

export interface SessionRow {
  session_id: string;
  target_id: string;
  session_type: string;
  rendering_classification: string | null;
  scan_configuration: unknown;
  local_scope_enabled: boolean;
  local_scope_reason: string | null;
  local_scope_record: ScopeRecord | null;
  scope_policy_version: string | null;
  tls_verification_disabled: boolean;
  started_at: string | Date;
  completed_at: string | Date | null;
  session_status: string;
}

export interface ScopeDecisionRow {
  decision_id: string;
  session_id: string;
  url: string;
  host: string | null;
  host_kind: string | null;
  address_class: string | null;
  addresses: string[];
  decision: "allowed" | "blocked";
  reason: string;
  dns_required: boolean;
  warnings: string[];
  policy_version: string;
  evaluated_at: string | Date;
}

export interface SnapshotRow {
  snapshot_id: string;
  target_id: string;
  session_id: string | null;
  snapshot_timestamp: string | Date;
  snapshot_reference: Record<string, unknown>;
}

export interface CreateTargetInput {
  projectId: string;
  targetUrl: string;
  targetDomain: string;
  scopeDefinition?: string | null;
  authorizationReference?: string | null;
  localScope?: boolean;
  localScopeReason?: string | null;
  localScopeEnabledAt?: Date | null;
}

export interface StartSessionOptions {
  sessionType?: "unauthenticated" | "authenticated";
  configuration?: Record<string, unknown>;
  record?: ScopeRecord | null;
  tlsVerificationDisabled?: boolean;
  now?: Date;
}

const TARGET_COLUMNS = `target_id, project_id, target_url, target_domain, scope_definition,
  authorization_reference, local_scope_enabled, local_scope_reason, local_scope_enabled_at, created_at`;

const SESSION_COLUMNS = `session_id, target_id, session_type, rendering_classification, scan_configuration,
  local_scope_enabled, local_scope_reason, local_scope_record, scope_policy_version,
  tls_verification_disabled, started_at, completed_at, session_status`;

export async function createProject(db: Database, name: string, description?: string): Promise<ProjectRow> {
  const result = await db.query<ProjectRow>(
    `insert into project (project_name, description) values ($1, $2) returning *`,
    [name, description ?? null],
  );
  return result.rows[0];
}

export async function listProjects(db: Database): Promise<ProjectRow[]> {
  const result = await db.query<ProjectRow>(
    `select project_id, project_name, description, created_at, updated_at from project order by created_at asc`,
  );
  return result.rows;
}

export async function createTarget(db: Database, input: CreateTargetInput): Promise<TargetRow> {
  const localScope = input.localScope === true;
  const reason = localScope ? (input.localScopeReason ?? null) : null;
  const enabledAt = localScope ? (input.localScopeEnabledAt ?? new Date()) : null;

  const result = await db.query<TargetRow>(
    `insert into target
       (project_id, target_url, target_domain, scope_definition, authorization_reference,
        local_scope_enabled, local_scope_reason, local_scope_enabled_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     returning ${TARGET_COLUMNS}`,
    [
      input.projectId,
      input.targetUrl,
      input.targetDomain,
      input.scopeDefinition ?? null,
      input.authorizationReference ?? null,
      localScope,
      reason,
      enabledAt,
    ],
  );

  return result.rows[0];
}

export async function getTarget(db: Database, targetId: string): Promise<TargetRow | null> {
  const result = await db.query<TargetRow>(`select ${TARGET_COLUMNS} from target where target_id = $1`, [targetId]);
  return result.rows[0] ?? null;
}

/** Change the switch on a target. A session that already started keeps its own copy. */
export async function setTargetScope(
  db: Database,
  targetId: string,
  values: { enabled: boolean; reason?: string | null; enabledAt?: Date },
): Promise<TargetRow> {
  const enabled = values.enabled === true;
  const result = await db.query<TargetRow>(
    `update target
        set local_scope_enabled = $2,
            local_scope_reason = $3,
            local_scope_enabled_at = $4
      where target_id = $1
      returning ${TARGET_COLUMNS}`,
    [targetId, enabled, enabled ? (values.reason ?? null) : null, enabled ? (values.enabledAt ?? new Date()) : null],
  );
  return result.rows[0];
}

/** Start a session and copy the target values one time. */
export async function startSession(
  db: Database,
  targetId: string,
  options: StartSessionOptions = {},
): Promise<SessionRow> {
  const startedAt = options.now ?? new Date();
  const record = options.record ?? null;

  const result = await db.query<SessionRow>(
    `insert into recon_session
       (target_id, session_type, scan_configuration, local_scope_enabled, local_scope_reason,
        local_scope_record, scope_policy_version, tls_verification_disabled, started_at)
     select $1, $2, $3::jsonb, t.local_scope_enabled, t.local_scope_reason,
            $4::jsonb, $5, $6, $7::timestamptz
       from target t
      where t.target_id = $1
     returning ${SESSION_COLUMNS}`,
    [
      targetId,
      options.sessionType ?? "unauthenticated",
      JSON.stringify(options.configuration ?? {}),
      record === null ? null : JSON.stringify(record),
      record?.policyVersion ?? null,
      options.tlsVerificationDisabled === true,
      startedAt,
    ],
  );

  return result.rows[0];
}

export async function getSession(db: Database, sessionId: string): Promise<SessionRow | null> {
  const result = await db.query<SessionRow>(
    `select ${SESSION_COLUMNS} from recon_session where session_id = $1`,
    [sessionId],
  );
  return result.rows[0] ?? null;
}

export async function finishSession(db: Database, sessionId: string, status = "complete"): Promise<void> {
  await db.query(`update recon_session set session_status = $2, completed_at = now() where session_id = $1`, [
    sessionId,
    status,
  ]);
}

/** Store the estimated rendering model for a session (Section 6.4). */
export async function setSessionRendering(
  db: Database,
  sessionId: string,
  classification: string,
): Promise<void> {
  await db.query(`update recon_session set rendering_classification = $2 where session_id = $1`, [
    sessionId,
    classification,
  ]);
}

/** Store one allow or block decision. */
export async function recordScopeDecision(
  db: Database,
  sessionId: string,
  check: Pick<GuardCheck, "record"> & { addresses?: readonly string[] },
): Promise<string> {
  const record = check.record;
  const addresses = check.addresses ?? [];

  const result = await db.query<{ decision_id: string }>(
    `insert into scope_decision
       (session_id, url, host, host_kind, address_class, addresses, decision, reason,
        dns_required, warnings, policy_version, evaluated_at)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10::jsonb, $11, $12::timestamptz)
     returning decision_id`,
    [
      sessionId,
      record.normalizedUrl ?? record.input,
      record.host,
      record.hostKind,
      record.addressClass,
      JSON.stringify(addresses),
      record.decision,
      record.reason,
      record.dnsValidationRequired,
      JSON.stringify(record.warnings),
      record.policyVersion,
      record.evaluatedAt,
    ],
  );

  return result.rows[0].decision_id;
}

export async function listScopeDecisions(db: Database, sessionId: string): Promise<ScopeDecisionRow[]> {
  const result = await db.query<ScopeDecisionRow>(
    `select decision_id, session_id, url, host, host_kind, address_class, addresses, decision,
            reason, dns_required, warnings, policy_version, evaluated_at
       from scope_decision
      where session_id = $1
      order by evaluated_at asc, created_at asc`,
    [sessionId],
  );
  return result.rows;
}

/** Copy the session scope values into a snapshot. */
export async function createSnapshot(db: Database, sessionId: string): Promise<SnapshotRow> {
  const result = await db.query<SnapshotRow>(
    `insert into recon_snapshot (target_id, session_id, snapshot_reference)
     select s.target_id, s.session_id,
            jsonb_build_object(
              'localScopeEnabled', s.local_scope_enabled,
              'localScopeReason', s.local_scope_reason,
              'localScopeRecord', s.local_scope_record,
              'scopePolicyVersion', s.scope_policy_version,
              'tlsVerificationDisabled', s.tls_verification_disabled
            )
       from recon_session s
      where s.session_id = $1
     returning snapshot_id, target_id, session_id, snapshot_timestamp, snapshot_reference`,
    [sessionId],
  );
  return result.rows[0];
}

export interface SessionScopeExport {
  format: "mapper-session-scope";
  version: 1;
  exportedAt: string;
  target: {
    url: string;
    domain: string;
    scopeDefinition: string | null;
    authorizationReference: string | null;
    localScopeEnabled: boolean;
    localScopeReason: string | null;
    localScopeEnabledAt: string | null;
  };
  session: {
    type: string;
    localScopeEnabled: boolean;
    localScopeReason: string | null;
    localScopeRecord: ScopeRecord | null;
    policyVersion: string | null;
    tlsVerificationDisabled: boolean;
    startedAt: string;
    status: string;
  };
  decisions: Array<{
    url: string;
    host: string | null;
    decision: string;
    reason: string;
    policyVersion: string;
    evaluatedAt: string;
  }>;
}

function iso(value: string | Date | null): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export async function exportSessionScope(db: Database, sessionId: string): Promise<SessionScopeExport> {
  const session = await getSession(db, sessionId);
  if (session === null) {
    throw new Error("Session not found.");
  }

  const target = await getTarget(db, session.target_id);
  if (target === null) {
    throw new Error("Target not found.");
  }

  const decisions = await listScopeDecisions(db, sessionId);

  return {
    format: "mapper-session-scope",
    version: 1,
    exportedAt: new Date().toISOString(),
    target: {
      url: target.target_url,
      domain: target.target_domain,
      scopeDefinition: target.scope_definition,
      authorizationReference: target.authorization_reference,
      localScopeEnabled: target.local_scope_enabled,
      localScopeReason: target.local_scope_reason,
      localScopeEnabledAt: iso(target.local_scope_enabled_at),
    },
    session: {
      type: session.session_type,
      localScopeEnabled: session.local_scope_enabled,
      localScopeReason: session.local_scope_reason,
      localScopeRecord: session.local_scope_record,
      policyVersion: session.scope_policy_version,
      tlsVerificationDisabled: session.tls_verification_disabled,
      startedAt: iso(session.started_at) ?? new Date().toISOString(),
      status: session.session_status,
    },
    decisions: decisions.map((row) => ({
      url: row.url,
      host: row.host,
      decision: row.decision,
      reason: row.reason,
      policyVersion: row.policy_version,
      evaluatedAt: iso(row.evaluated_at) ?? new Date().toISOString(),
    })),
  };
}

/** Put an export back into another database, under one project. */
export async function importSessionScope(
  db: Database,
  data: SessionScopeExport,
  options: { projectId: string },
): Promise<{ targetId: string; sessionId: string }> {
  if (data.format !== "mapper-session-scope" || data.version !== 1) {
    throw new Error("Unsupported scope export.");
  }

  const target = await createTarget(db, {
    projectId: options.projectId,
    targetUrl: data.target.url,
    targetDomain: data.target.domain,
    scopeDefinition: data.target.scopeDefinition,
    authorizationReference: data.target.authorizationReference,
    localScope: data.target.localScopeEnabled,
    localScopeReason: data.target.localScopeReason,
    localScopeEnabledAt: data.target.localScopeEnabledAt === null ? null : new Date(data.target.localScopeEnabledAt),
  });

  const session = await startSession(db, target.target_id, {
    sessionType: data.session.type === "authenticated" ? "authenticated" : "unauthenticated",
    record: data.session.localScopeRecord,
    tlsVerificationDisabled: data.session.tlsVerificationDisabled,
    now: new Date(data.session.startedAt),
  });

  for (const decision of data.decisions) {
    await db.query(
      `insert into scope_decision
         (session_id, url, host, host_kind, address_class, addresses, decision, reason,
          dns_required, warnings, policy_version, evaluated_at)
       values ($1, $2, $3, null, null, '[]'::jsonb, $4, $5, false, '[]'::jsonb, $6, $7::timestamptz)`,
      [
        session.session_id,
        decision.url,
        decision.host,
        decision.decision === "allowed" ? "allowed" : "blocked",
        decision.reason,
        decision.policyVersion,
        decision.evaluatedAt,
      ],
    );
  }

  return { targetId: target.target_id, sessionId: session.session_id };
}
