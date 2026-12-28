-- 0117 (ADR 047): a site can be closed. `site_visibility` holds the site's own setting; a site
-- without a row never chose and is public. The hoster's right beside it is the entitlement
-- `public_site` in `tenants.entitlements`, which needs no migration.
--
-- Who touches it: the site's administrator through mycel_app; mycel_platform inserts a row when a
-- tenant is created closed and reads it back; mycel_auth reads it with the hostname and the
-- entitlements, before a tenant context exists (ADR 011 rule 1). Neither can change a row.
--
-- `site_passes` holds what lets a member view a closed site: first a code of one minute, then,
-- once redeemed, a pass of twelve hours, in one row whose `expires_at` moves. Only hashes are kept.
-- The foreign key to the membership ends a pass with the membership, in the same transaction, also
-- when the installation erases the operator (0054). mycel_app may delete, to keep the number of
-- passes per operator bounded; the hourly sweep takes what expired over an hour ago.
--
-- Rejected: a column on `tenants` (mycel_app may not write that table, 0010), and a signed cookie
-- without a row (nothing to end when a member is removed, and a code could be used twice).
create table site_visibility (
  tenant_id   uuid primary key references tenants(id),
  visibility  text not null check (visibility in ('public', 'closed')),
  updated_at  timestamptz not null
);
alter table site_visibility enable row level security;
alter table site_visibility force row level security;
create policy tenant_isolation on site_visibility to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert, update (visibility, updated_at) on site_visibility to mycel_app;

grant select on site_visibility to mycel_auth;
create policy auth_lookup on site_visibility for select to mycel_auth using (true);

grant select, insert on site_visibility to mycel_platform;
create policy platform_read on site_visibility for select to mycel_platform using (true);
create policy platform_create on site_visibility for insert to mycel_platform with check (true);

create table site_passes (
  id           uuid primary key,
  tenant_id    uuid not null references tenants(id),
  operator_id  uuid not null,
  state_hash   text not null check (state_hash ~ '^[0-9a-f]{64}$'),
  code_hash    text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  token_hash   text check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at   timestamptz not null,
  expires_at   timestamptz not null check (expires_at > created_at),
  foreign key (tenant_id, operator_id) references tenant_memberships (tenant_id, operator_id)
    on delete cascade
);
create index site_passes_operator on site_passes (tenant_id, operator_id, created_at);
create unique index site_passes_code on site_passes (code_hash);
create unique index site_passes_token on site_passes (token_hash) where token_hash is not null;
alter table site_passes enable row level security;
alter table site_passes force row level security;
create policy tenant_isolation on site_passes to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert, update (token_hash, expires_at), delete on site_passes to mycel_app;

grant select, delete on site_passes to mycel_janitor;
create policy janitor_read on site_passes for select to mycel_janitor
  using (expires_at < now() - interval '1 hour');
create policy janitor_sweep on site_passes for delete to mycel_janitor
  using (expires_at < now() - interval '1 hour');
