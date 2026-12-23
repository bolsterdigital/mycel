-- Images drawn for a mail (ADR 042 amendment of 2026-12-23): a chart as a PNG, which a
-- newsletter shows from the site's own address. A row is one drawing of one block of one revision
-- in one locale; the bytes are in the blob store under `tenants/<tenant>/mail-images/<id>.png`.
--
-- What was sent stays as it was sent (ADR 018 rule 4): `mycel_app` may insert and read a row and
-- nothing else, so no later save or theme change replaces an image a sent mail points at. The
-- unique key makes a retry and a second worker find the first drawing; `fingerprint` is the digest
-- of what was drawn, so a test after a theme change gets an image of its own.
--
-- The item decides who may see an image, at the moment it is read (packages/core/src/mailing/
-- images.ts); the row holds no copy of that decision. No role besides `mycel_app` gets a grant.
--
-- Rejected: a reference to `mail_editions` (a test mail and a welcome series have images and no
-- edition), the bytes in the row (every other file is in the blob store, and a dump would carry
-- them twice) and a row in `media` (an editor could delete it, and it counts as an upload).
create table mail_images (
  tenant_id    uuid not null references tenants(id),
  id           uuid not null,
  item_id      uuid not null,
  revision_id  uuid not null,
  locale       text not null check (locale ~ '^[a-z]{2,3}(-[A-Z]{2})?$'),
  block_id     text not null check (block_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  fingerprint  text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  checksum     text not null check (checksum ~ '^[0-9a-f]{64}$'),
  width        integer not null check (width > 0),
  height       integer not null check (height > 0),
  alt          text not null,
  created_at   timestamptz not null,
  primary key (tenant_id, id),
  unique (tenant_id, item_id, revision_id, locale, block_id, fingerprint),
  foreign key (tenant_id, item_id, revision_id)
    references content_revisions (tenant_id, item_id, id)
);
alter table mail_images enable row level security;
alter table mail_images force row level security;
create policy tenant_isolation on mail_images to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert on mail_images to mycel_app;
