-- 0126: following a podcast by mail (ADR 010 rule 10, ADR 046; docs/reference/mail.md), in the
-- shape of following a section (0097): one follow per podcast (`mail_podcast_follows`) with the
-- signup form whose list hears of new episodes, and one announcement per episode
-- (`mail_podcast_follow_announcements`), sent as an edition or skipped with a reason.
--
-- An episode can also stand in a followed section. Both lists are then told, each with an edition
-- of its own, and nobody twice: `mail_editions.except_list` names the list whose confirmed members
-- the delivery leaves out, because they get the other one. It is null for every other edition.
--
-- Rejected: a nullable section and podcast on the tables of 0097 (their primary keys are the
-- section and the article, and both would have to be rebuilt around what is absent), and a table of
-- who was told already (`mail_sends` is the one record of who was sent what).
alter table podcasts add unique (tenant_id, id);

create table mail_podcast_follows (
  tenant_id      uuid not null references tenants(id),
  podcast_id     uuid not null,
  form_id        uuid not null,
  enabled        boolean not null default false,
  enabled_since  timestamptz,
  updated_at     timestamptz not null,
  primary key (tenant_id, podcast_id),
  check (enabled = (enabled_since is not null)),
  foreign key (tenant_id, podcast_id) references podcasts (tenant_id, id) on delete cascade,
  foreign key (tenant_id, form_id) references forms (tenant_id, id)
);

create table mail_podcast_follow_announcements (
  tenant_id     uuid not null references tenants(id),
  item_id       uuid not null,
  podcast_id    uuid not null,
  edition_id    uuid,
  skipped       text check (skipped in ('monthly_limit', 'no_recipients', 'no_sending_domain')),
  announced_at  timestamptz not null,
  primary key (tenant_id, item_id),
  check ((edition_id is null) <> (skipped is null))
);
create index mail_podcast_follow_announcements_podcast
  on mail_podcast_follow_announcements (tenant_id, podcast_id, announced_at desc);

alter table mail_podcast_follows enable row level security;
alter table mail_podcast_follows force row level security;
create policy tenant_isolation on mail_podcast_follows to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert, update (form_id, enabled, enabled_since, updated_at)
  on mail_podcast_follows to mycel_app;

alter table mail_podcast_follow_announcements enable row level security;
alter table mail_podcast_follow_announcements force row level security;
create policy tenant_isolation on mail_podcast_follow_announcements to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert on mail_podcast_follow_announcements to mycel_app;

alter table mail_editions
  add column except_list text check (except_list ~ '^[a-z0-9][a-z0-9-]{0,62}$');

select tenant_removal_rights('mail_podcast_follows');
select tenant_removal_rights('mail_podcast_follow_announcements');
