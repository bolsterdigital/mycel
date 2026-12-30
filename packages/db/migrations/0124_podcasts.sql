-- 0124: a podcast is its own entity (ADR 046; docs/reference/content-model.md), beside `sections`
-- and in its shape. An article joins one in its document (`podcast`), so the link lives in the
-- revision and only `content_block_refs` gains a type for it.
--
-- `enabled_at` is the first time it was switched on. From then on the slug is fixed, because
-- subscribers keep the feed's address; the check says it for a podcast that is on.
--
-- `sections.podcast` (0115) goes without a conversion: only a trial site ever had one, and no feed
-- was submitted to a directory (ADR 046, consequences). A cover job still waiting from before names a
-- section and ends as malformed; the hourly round plans the covers of the podcasts that are on.
--
-- Rejected: a foreign key from the reference to the podcast (a reference is a fact about an
-- immutable revision and outlives its target, as for sections); `content.podcast.delete` refuses
-- while a revision that counts names it.
create table podcasts (
  id               uuid primary key,
  tenant_id        uuid not null references tenants(id),
  slug             text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  title            jsonb not null check (jsonb_typeof(title) = 'object'),
  description      jsonb check (jsonb_typeof(description) = 'object'),
  image_id         uuid,
  image_placement  jsonb,
  maker            text,
  category         text,
  explicit         boolean not null default false,
  format           text not null default 'episodic' check (format in ('episodic', 'serial')),
  links            jsonb not null default '[]' check (jsonb_typeof(links) = 'array'),
  support          jsonb check (jsonb_typeof(support) = 'object'),
  enabled          boolean not null default false,
  enabled_at       timestamptz,
  created_at       timestamptz not null,
  updated_at       timestamptz not null,
  unique (tenant_id, slug),
  foreign key (tenant_id, image_id) references media (tenant_id, id),
  check (not enabled or (enabled_at is not null and category is not null))
);
create index podcasts_cover on podcasts (tenant_id, image_id) where image_id is not null;

alter table podcasts enable row level security;
alter table podcasts force row level security;
create policy tenant_isolation on podcasts to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert, update, delete on podcasts to mycel_app;
select tenant_removal_rights('podcasts');

alter table content_block_refs drop constraint content_block_refs_type_check;
alter table content_block_refs add constraint content_block_refs_type_check
  check (type in ('form', 'item', 'author', 'section', 'media', 'person', 'person_group',
    'campaign', 'video', 'podcast'));

alter table sections drop column podcast;
