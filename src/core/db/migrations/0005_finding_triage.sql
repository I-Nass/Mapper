-- Mapper 0005: finding triage status (open, verified, false-positive).

alter table finding
  add column if not exists status text not null default 'open'
  check (status in ('open', 'verified', 'false-positive'));
