-- Persist endpoint schemas and third-party integration evidence for history and reports.

create table if not exists discovered_endpoint (
  endpoint_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references recon_session (session_id) on delete cascade,
  url text not null,
  method text not null,
  kind text not null,
  source_url text not null,
  evidence text not null,
  parameters jsonb not null default '[]'::jsonb,
  request_body jsonb,
  created_at timestamptz not null default now()
);

create table if not exists third_party_tracker (
  tracker_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references recon_session (session_id) on delete cascade,
  name text not null,
  category text not null,
  evidence text not null,
  source_url text not null,
  line integer,
  matched_text text,
  context text,
  confidence text,
  created_at timestamptz not null default now()
);

create index if not exists discovered_endpoint_session_idx on discovered_endpoint (session_id);
create index if not exists third_party_tracker_session_idx on third_party_tracker (session_id);
