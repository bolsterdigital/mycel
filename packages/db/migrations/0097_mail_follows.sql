-- 0097 (MY-318, ADR 010 rule 10): following a section by mail, the second automation. A section
-- can have one follow (`mail_follows`): the signup form whose list hears of new articles, a
-- switch, and since when it is on. Only an article first published after `enabled_since` is
-- announced, so an archive import with an older first publication sends nothing. An
-- announcement (`mail_follow_announcements`) is one per article: its primary key is what makes a
-- correction, a republication or a later translation send nothing. It names the edition that
-- carried it (0070), or no edition with the reason when nothing went out.
--
-- Both are site configuration and history without a person in them: tenant data under forced RLS
-- with grants for `mycel_app` only, since the trigger runs as tenant work (ADR 011 rule 3). An
-- announcement names its edition by id without a foreign key: an edition's key holds its locale.
--
-- Rejected: a follow column on `sections` (switching it on is a send decision behind
-- `mailing:send`, ADR 018 rule 5, while a section is edited with `content:publish`), and a column
-- on `mail_editions` (that table may only be inserted into, and an announcement that sent
-- nothing has no edition).
alter table sections add unique (tenant_id, id);

create table mail_follows (
  tenant_id      uuid not null references tenants(id),
  section_id     uuid not null,
  form_id        uuid not null,
  enabled        boolean not null default false,
  enabled_since  timestamptz,
  updated_at     timestamptz not null,
  primary key (tenant_id, section_id),
  check (enabled = (enabled_since is not null)),
  foreign key (tenant_id, section_id) references sections (tenant_id, id) on delete cascade,
  foreign key (tenant_id, form_id) references forms (tenant_id, id)
);

create table mail_follow_announcements (
  tenant_id     uuid not null references tenants(id),
  item_id       uuid not null,
  section_id    uuid not null,
  edition_id    uuid,
  skipped       text check (skipped in ('monthly_limit', 'no_recipients')),
  announced_at  timestamptz not null,
  primary key (tenant_id, item_id),
  check ((edition_id is null) <> (skipped is null))
);
create index mail_follow_announcements_section
  on mail_follow_announcements (tenant_id, section_id, announced_at desc);

alter table mail_follows enable row level security;
alter table mail_follows force row level security;
create policy tenant_isolation on mail_follows to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert, update (form_id, enabled, enabled_since, updated_at) on mail_follows to mycel_app;

alter table mail_follow_announcements enable row level security;
alter table mail_follow_announcements force row level security;
create policy tenant_isolation on mail_follow_announcements to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert on mail_follow_announcements to mycel_app;
