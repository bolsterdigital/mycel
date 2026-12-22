-- A pending send belongs to this installation, like its job and the authority behind it.
-- Keep a refusal beside the draft until an editor plans it again. The item lock serialises
-- changes to the plan, saves, and the actual send; no new background role is needed.
create table mail_edition_schedules (
  tenant_id uuid not null references tenants(id),
  item_id uuid not null,
  id uuid not null,
  run_at timestamptz not null,
  locales text[] not null,
  site jsonb not null,
  actor jsonb not null,
  failure text check (failure in ('late', 'authorization', 'suspended', 'readiness', 'limit', 'failed')),
  primary key (tenant_id, item_id),
  foreign key (tenant_id, item_id) references content_items (tenant_id, id) on delete cascade
);
alter table mail_edition_schedules enable row level security;
alter table mail_edition_schedules force row level security;
create policy tenant_isolation on mail_edition_schedules to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert, update, delete on mail_edition_schedules to mycel_app;
