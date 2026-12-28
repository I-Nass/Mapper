-- Persist observed form structure without submitting values or recording field contents.
alter table discovered_endpoint add column if not exists form_behavior jsonb;
