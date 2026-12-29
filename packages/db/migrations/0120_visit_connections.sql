-- 0120 (ADR 044 rule 9): which site in the outside counter holds a tenant's visits, and the
-- read-only key that reads it. One row per tenant, made and removed by the platform alone.
--
-- Who touches it: mycel_platform writes the row, inside the context of the one tenant it names,
-- and cannot read the encrypted key back; mycel_app reads its own row and can write none, so no
-- use case and no administrator of a site can point it at another site or key. The key is
-- encrypted with CONNECTION_CREDENTIAL_KEY and bound to the tenant and the name, so a row that is
-- moved or renamed by hand does not decrypt.
--
-- Rejected: a provider in `connections` (0024; mycel_app writes that table and an administrator
-- sets its keys), and a column on `site_settings` (exported with the site, and written by
-- mycel_app).
create table visit_connections (
  tenant_id     uuid primary key references tenants(id),
  site          text not null check (site <> ''),
  ciphertext    text not null check (ciphertext like 'v1:%'),
  connected_at  timestamptz not null
);
alter table visit_connections enable row level security;
alter table visit_connections force row level security;

create policy tenant_isolation on visit_connections to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select on visit_connections to mycel_app;

create policy platform_connect on visit_connections to mycel_platform
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select (tenant_id, site, connected_at), insert, update (site, ciphertext, connected_at), delete
  on visit_connections to mycel_platform;

select tenant_removal_rights('visit_connections');
