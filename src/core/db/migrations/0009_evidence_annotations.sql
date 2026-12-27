create table if not exists evidence_annotation (
  session_id uuid not null references recon_session (session_id) on delete cascade,
  evidence_id text not null,
  note text not null default '',
  updated_at timestamptz not null default now(),
  primary key (session_id, evidence_id),
  check (char_length(note) <= 4000)
);

create index if not exists evidence_annotation_session_idx on evidence_annotation (session_id);
