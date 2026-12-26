-- A site's sending domain for bulk mail (ADR 010 rule 8).
--
-- * `sending_domains`: at most one row per tenant, hence `tenant_id` as the primary key. `domain`
--   is unique over the installation: two sites never send from one domain, and an insert that
--   meets another site's row is a no-op that names nobody. `provider_ref` and `records` are what
--   the mail provider answered: its name for the registration, and the DNS records with whether it
--   found each. `verified_at` is set by a check that found everything and withdrawn after three
--   daily misses (`check_failures`); `first_bulk_at` starts the warm-up ceiling of a new domain.
--   Not exported (export.ts): a registration belongs to this installation's provider account, and
--   a verification copied to another installation would vouch for a domain nobody set up there.
-- * `mail_follow_announcements.skipped` gains `no_sending_domain`: an article that was not
--   announced because the site may send no bulk mail, beside the two reasons of 0097.
--
-- Rejected: columns on `tenants` (a tenant's own data behind the platform's table, and no place
-- for the records), a row per DNS record (they are replaced as one answer, never queried apart),
-- and several domains per site (one newsletter sender is what a reader recognises; a second is a
-- migration when someone needs it).
create table sending_domains (
  tenant_id       uuid primary key references tenants(id),
  domain          text not null unique
                    check (domain = lower(domain) and char_length(domain) between 3 and 253),
  provider_ref    text check (char_length(provider_ref) between 1 and 200),
  records         jsonb not null default '[]' check (jsonb_typeof(records) = 'array'),
  verified_at     timestamptz,
  last_checked_at timestamptz,
  check_failures  integer not null default 0 check (check_failures >= 0),
  first_bulk_at   timestamptz,
  created_at      timestamptz not null
);

alter table sending_domains enable row level security;
alter table sending_domains force row level security;
create policy tenant_isolation on sending_domains to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert, update, delete on sending_domains to mycel_app;

alter table mail_follow_announcements
  drop constraint mail_follow_announcements_skipped_check,
  add constraint mail_follow_announcements_skipped_check
    check (skipped in ('monthly_limit', 'no_recipients', 'no_sending_domain'));
