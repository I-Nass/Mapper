alter table recon_session add column if not exists scan_kind text not null default 'web';
alter table recon_session add column if not exists extra_payload_json jsonb;
