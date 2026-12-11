-- Mapper 0006: exact finding location (source_url, line, column_num).

alter table finding add column if not exists source_url text;
alter table finding add column if not exists line integer;
alter table finding add column if not exists column_num integer;
