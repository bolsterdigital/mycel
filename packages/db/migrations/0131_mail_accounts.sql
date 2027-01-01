-- A site's own account at the provider of bulk mail (ADR 010 rule 7).
--
-- * `mail_accounts`: at most one row per tenant. `account_id` is the provider's name for the
--   account, `ciphertext` the key that sends and reads for that site only, encrypted like every
--   other credential (AES-256-GCM, CONNECTION_CREDENTIAL_KEY, bound to this tenant and account).
--   It stays when the site removes its sending domain: the provider has room for few accounts, and
--   the next domain uses the same one. Not exported (export.ts): it belongs to this installation.
-- * `sending_domains.provider_ref` may hold 320 characters instead of 200: a provider that finds a
--   registration by its domain needs the domain, up to 253, next to the registration's id.
--
-- Rejected: a row in `connections` (what a site's administrator connects and sees; this account is
-- the installation's and has no screen), and a column on `sending_domains` (that row goes with the
-- domain, and the account would go with it).
create table mail_accounts (
  tenant_id   uuid primary key references tenants(id),
  account_id  text not null check (char_length(account_id) between 1 and 200),
  ciphertext  text not null,
  created_at  timestamptz not null default now()
);

alter table mail_accounts enable row level security;
alter table mail_accounts force row level security;
create policy tenant_isolation on mail_accounts to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert, update, delete on mail_accounts to mycel_app;
select tenant_removal_rights('mail_accounts');

alter table sending_domains
  drop constraint sending_domains_provider_ref_check,
  add constraint sending_domains_provider_ref_check
    check (char_length(provider_ref) between 1 and 320);
