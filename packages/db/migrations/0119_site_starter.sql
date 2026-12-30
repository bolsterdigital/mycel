-- 0119: the examples a new site can start with. One row per site that asked for them says which
-- ones and how far that is: in the queue, placed, or failed until they are asked for again. A site
-- without a row never asked. It is what the asking side reads back, what makes a second request do
-- nothing, and what tells a site with examples from a site with content of its own.
--
-- It holds no answers and nobody's name: what the asker filled in travels in the job and goes with
-- it. The examples themselves are ordinary content; their revisions say who sent them.
--
-- Who touches it: mycel_app, in the site's own context, also for the hoster who asks and for the
-- worker that places. mycel_platform has no right here.
--
-- Rejected: reading the state off the job (finished jobs are deleted after a month, and a failed
-- one looks like one that waits), columns on `tenants` (mycel_app may not write that table, 0010),
-- and a setting beside the theme (settings are edited, versioned and restored; this is a fact).
create table site_starter (
  tenant_id     uuid primary key references tenants(id),
  pack          text not null check (pack in ('campaign')),
  locale        text not null,
  topic         text not null,
  state         text not null check (state in ('queued', 'placed', 'failed')),
  requested_at  timestamptz not null,
  settled_at    timestamptz,
  check ((state = 'queued') = (settled_at is null))
);
alter table site_starter enable row level security;
alter table site_starter force row level security;
create policy tenant_isolation on site_starter to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert, update (pack, locale, topic, state, requested_at, settled_at)
  on site_starter to mycel_app;

select tenant_removal_rights('site_starter');
