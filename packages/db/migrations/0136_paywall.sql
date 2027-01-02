-- 0136 (ADR 050, docs/reference/content-model.md): how a site asks its readers to sign up or pay,
-- and the access a new article starts with. A versioned value on the site's settings row like
-- `mail_sender` (0135): tenant-owned under forced RLS (0026), exported and imported with the site,
-- and deleted with the tenant. Null reads as the form `none`, so every existing site stays as it
-- is without a backfill. `mycel_app` already selects and updates the row; no other role reads it.
--
-- The value is checked in core (`Paywall`). Rejected: a column per choice, which needs a migration
-- for each later one, and anything beside an item: who may read an article stays in its revision.
alter table site_settings
  add column paywall jsonb,
  add column paywall_version integer not null default 0 check (paywall_version >= 0);
