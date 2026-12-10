-- Mapper 0003: discovery artifacts (Section 11.2, Phase 2).

create table if not exists route (
  route_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references recon_session (session_id) on delete cascade,
  path text not null,
  depth integer not null default 0,
  parent_path text,
  observed boolean not null default false,
  confidence text not null default 'observed'
    check (confidence in ('observed','reconstructed','partial','inferred','unavailable')),
  source text not null,
  created_at timestamptz not null default now()
);

create table if not exists resource (
  resource_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references recon_session (session_id) on delete cascade,
  url text not null,
  kind text not null,
  content_type text,
  bytes integer,
  sha256 text,
  created_at timestamptz not null default now()
);

create table if not exists component (
  component_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references recon_session (session_id) on delete cascade,
  name text not null,
  origin text not null,
  source_resource_id uuid references resource (resource_id) on delete set null,
  confidence text not null default 'inferred',
  created_at timestamptz not null default now()
);

create table if not exists resource_relationship (
  relationship_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references recon_session (session_id) on delete cascade,
  from_ref text not null,
  to_ref text not null,
  kind text not null,
  evidence text,
  created_at timestamptz not null default now()
);

create table if not exists finding (
  finding_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references recon_session (session_id) on delete cascade,
  category text not null,
  severity text not null default 'info' check (severity in ('info','low','medium','high')),
  title text not null,
  detail text,
  evidence text,
  redacted boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists recon_evidence (
  evidence_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references recon_session (session_id) on delete cascade,
  subject text not null,
  kind text not null,
  detail text,
  source_url text,
  created_at timestamptz not null default now()
);

create index if not exists route_session_idx on route (session_id);
create index if not exists resource_session_idx on resource (session_id);
create index if not exists component_session_idx on component (session_id);
create index if not exists finding_session_idx on finding (session_id);
