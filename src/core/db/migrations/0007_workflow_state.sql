alter table finding add column if not exists note text;

create table if not exists crawl_frontier (
  session_id text primary key,
  target_url text not null,
  queue_json jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists scan_profile (
  profile_id uuid primary key default gen_random_uuid(),
  name text not null unique,
  config_json jsonb not null,
  created_at timestamptz not null default now()
);
