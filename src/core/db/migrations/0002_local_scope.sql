-- Mapper 0002: local and private scope (Section 25, Phase 3).

alter table target
  add column if not exists local_scope_enabled boolean not null default false,
  add column if not exists local_scope_reason text,
  add column if not exists local_scope_enabled_at timestamptz;

alter table recon_session
  add column if not exists local_scope_enabled boolean not null default false,
  add column if not exists local_scope_reason text,
  add column if not exists local_scope_record jsonb,
  add column if not exists scope_policy_version text,
  add column if not exists tls_verification_disabled boolean not null default false;

-- Rule 6 of Section 25.2: no switch without a reason of 10 characters or more.
alter table target
  drop constraint if exists target_local_scope_reason_check;

alter table target
  add constraint target_local_scope_reason_check
  check (
    local_scope_enabled = false
    or (local_scope_reason is not null and char_length(btrim(local_scope_reason)) >= 10)
  );

create table if not exists scope_decision (
  decision_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references recon_session (session_id) on delete cascade,
  url text not null,
  host text,
  host_kind text,
  address_class text,
  addresses jsonb not null default '[]'::jsonb,
  decision text not null check (decision in ('allowed', 'blocked')),
  reason text not null,
  dns_required boolean not null default false,
  warnings jsonb not null default '[]'::jsonb,
  policy_version text not null,
  evaluated_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists scope_decision_session_idx on scope_decision (session_id, evaluated_at);

create table if not exists recon_snapshot (
  snapshot_id uuid primary key default gen_random_uuid(),
  target_id uuid not null references target (target_id) on delete cascade,
  session_id uuid references recon_session (session_id) on delete set null,
  snapshot_timestamp timestamptz not null default now(),
  snapshot_reference jsonb not null
);

create index if not exists recon_snapshot_target_idx on recon_snapshot (target_id, snapshot_timestamp);
