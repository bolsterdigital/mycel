-- 0113: announcement bars, one row each (ADR 045).
--
-- A bar leads to a content item or to an address, carries its own words per locale and is on while
-- `published_at` is set. When it shows is worked out at each read from these columns, the
-- publication, the campaign and the event: no column says "running", so none can be out of date.
-- The target is a column with a foreign key, not part of a document, and the period is columns, so
-- the database refuses what no write path may store: a bar without a target or with two, an
-- address without an end, and an end that is not after the begin.
--
-- Rejected: a `priority` (the begin decides, ADR 045 rule 5), revisions as navigation has (three
-- short texts, and the audit log says who changed them), and an index for "which bars are on" (a
-- site has tens of bars, which the primary key already reads per tenant).

create table site_announcements (
  tenant_id       uuid not null references tenants(id),
  id              uuid not null,
  target_item_id  uuid,
  target_href     text,
  -- `{ label, text, action }`, each per locale; a locale left out inherits (rule 3).
  texts           jsonb not null,
  -- Null: it begins when it is switched on.
  starts_at       timestamptz,
  -- Null: it ends with its target, a campaign or an event (rule 4).
  ends_at         timestamptz,
  -- When it was switched on; null for a draft.
  published_at    timestamptz,
  -- What a save names as its base.
  version         integer not null check (version > 0),
  created_at      timestamptz not null,
  updated_at      timestamptz not null,
  primary key (tenant_id, id),
  foreign key (tenant_id, target_item_id) references content_items (tenant_id, id),
  constraint site_announcements_one_target check (num_nonnulls(target_item_id, target_href) = 1),
  constraint site_announcements_address_ends check (target_href is null or ends_at is not null),
  constraint site_announcements_end_after_begin
    check (ends_at > coalesce(starts_at, published_at))
);

alter table site_announcements enable row level security;
alter table site_announcements force row level security;
create policy tenant_isolation on site_announcements to mycel_app
  using (tenant_id = current_tenant_id())
  with check (tenant_id = current_tenant_id());
grant select, insert, update, delete on site_announcements to mycel_app;
