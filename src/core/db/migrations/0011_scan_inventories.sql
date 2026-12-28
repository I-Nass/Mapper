-- Persist bounded inventories derived from response headers and fetched JS.
create table if not exists scan_inventory (
  session_id uuid primary key references recon_session (session_id) on delete cascade,
  service_workers jsonb not null default '[]'::jsonb,
  cookie_attributes jsonb not null default '[]'::jsonb,
  client_hint_observation jsonb
);
