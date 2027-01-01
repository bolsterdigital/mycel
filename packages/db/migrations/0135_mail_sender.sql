-- 0135 (docs/reference/mail.md): who a site's newsletters are from: a name, the part before the @
-- of its sending domain and a reply address. A versioned value on the site's settings row like
-- `analytics` (0080): the row is tenant-owned under forced RLS (0026), exported and imported with
-- the site, and deleted with the tenant. Null reads as "the site's name, the installation's
-- address", so every existing tenant sends as it did without a backfill. `mycel_app` already
-- selects and updates the row; no other role reads it.
--
-- The value is checked in core (`MailSender`). Rejected: columns on `sending_domains` (0111),
-- which go when a site replaces its domain and are not exported.
alter table site_settings
  add column mail_sender jsonb,
  add column mail_sender_version integer not null default 0 check (mail_sender_version >= 0);
