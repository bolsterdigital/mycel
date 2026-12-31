-- 0127: the personal feed of a supporter for a podcast (ADR 048; docs/reference/readers.md).
--
-- One row per supporter and podcast. The address in the podcast app is a signed name of this row, so
-- nothing here opens a feed: there is no token and no hash. Renewing deletes the row and inserts
-- another one, and ending deletes it; `mycel_app` has no update, so a row can never be moved to
-- another supporter or podcast.
--
-- What the feed holds is not stored: the grants of the supporter decide at every request.
--
-- Operational, not part of an export: the address hangs on this installation's hostname and signing
-- secret, like a reader's session. Rejected: a `revoked_at` (a reader that forgets to ask for it
-- opens an ended feed) and a last-used moment (a record of when somebody listens).
create table podcast_feeds (
  id            uuid primary key,
  tenant_id     uuid not null references tenants(id),
  supporter_id  uuid not null,
  podcast_id    uuid not null,
  created_at    timestamptz not null,
  unique (tenant_id, supporter_id, podcast_id),
  foreign key (tenant_id, supporter_id) references supporters (tenant_id, id),
  foreign key (tenant_id, podcast_id) references podcasts (tenant_id, id) on delete cascade
);
create index podcast_feeds_podcast on podcast_feeds (tenant_id, podcast_id);

alter table podcast_feeds enable row level security;
alter table podcast_feeds force row level security;
create policy tenant_isolation on podcast_feeds to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert, delete on podcast_feeds to mycel_app;

grant select (id, tenant_id, supporter_id), delete on podcast_feeds to mycel_erasure;
create policy erasure_apply on podcast_feeds to mycel_erasure
  using (tenant_id = current_tenant_id());

select tenant_removal_rights('podcast_feeds');
