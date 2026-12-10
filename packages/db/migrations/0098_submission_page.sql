-- A stable tie-breaker keeps adjacent pages complete when submissions share a timestamp.
create index form_submissions_page on form_submissions (tenant_id, form_id, created_at desc, id);
drop index form_submissions_form;

-- Only an aggregate travels with the audit row, never exported cells.
alter table audit_log add column exported_rows integer check (exported_rows >= 0);
