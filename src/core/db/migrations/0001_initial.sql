-- Mapper 0001: projects, targets and reconnaissance sessions (Section 11.2).

create table if not exists project (
  project_id uuid primary key default gen_random_uuid(),
  project_name text not null,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists target (
  target_id uuid primary key default gen_random_uuid(),
  project_id uuid not null references project (project_id) on delete cascade,
  target_url text not null,
  target_domain text not null,
  scope_definition text,
  authorization_reference text,
  created_at timestamptz not null default now()
);

create table if not exists recon_session (
  session_id uuid primary key default gen_random_uuid(),
  target_id uuid not null references target (target_id) on delete cascade,
  session_type text not null default 'unauthenticated',
  rendering_classification text,
  scan_configuration jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  session_status text not null default 'running'
);
