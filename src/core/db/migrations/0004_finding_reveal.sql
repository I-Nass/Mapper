-- Mapper 0004: protected evidence reveal (Section 5.5, 13.6).
--
-- Keeps the raw match for a redacted finding so the operator can reveal it on
-- demand in the app. Reports and exports keep the redacted evidence and never
-- read this column.

alter table finding add column if not exists reveal text;
