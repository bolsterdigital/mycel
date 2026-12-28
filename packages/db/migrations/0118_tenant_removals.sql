-- 0118: removing a site (ADR 015 rule 7 as amended 2026-12-28, ADR 011 rules 1 and 2).
--
-- `tenant_removals` is the installation register of removed sites: the tenant's id and slug, when
-- it was asked and by which platform actor (a token fingerprint, `cli`), never a person.
-- Installation data like `operator_erasures` (no tenant_id, no RLS): the row outlives the tenant
-- it names. It does three things. It is the queue: the worker removes every registered site that
-- still exists. It is the log ADR 015 asks for, because the audit log of a removed site goes with
-- the site. And it holds the slug for ninety days, so nobody takes over an address people know.
-- `revoked_at` withdraws a row: a site removed by mistake and brought back from a backup would
-- otherwise disappear again at the next run.
--
-- mycel_platform registers and revokes (0010; the platform API enters it from the authentication
-- login) and deletes nothing. The rows themselves go as `mycel_removal`: a role that cannot log
-- in, that only the schema owner enters (the worker and the command line, never a front), and
-- that may delete, and nothing else, the rows of the tenant the transaction names. It has no
-- select grant, so a statement of this role cannot choose its rows: every delete is `delete from
-- <table>` and the policy decides what that reaches. `tenant_removal_rights` gives one table
-- that grant and policy, and `remove_current_tenant` takes the tenant row last; a later migration that adds a tenant table calls it, and the removal
-- conformance test fails for a table that was forgotten.
-- Rejected: delete grants for mycel_platform (the fronts can enter it, and one wrong id in a
-- request would then cost a site), `on delete cascade` from `tenants` (one statement by whoever
-- may delete a tenant row removes everything, with no policy per table in between, and 120
-- foreign keys would change), and a security-definer function (the owner sees no tenant row
-- under forced RLS since 0018).

create table tenant_removals (
  -- The id of the removed tenant. No foreign key: the tenant row is what goes. Not called
  -- tenant_id: a column of that name marks a tenant's own rows, behind row level security.
  id               uuid primary key,
  slug             text not null,
  requested_at     timestamptz not null default now(),
  -- The platform actor of the audit log (packages/db/src/platform.ts), never an address.
  requested_by     text not null,
  -- ADR 035 for the operators this removal leaves without any site, when the hoster asks.
  erase_operators  boolean not null default false,
  -- Set once rows and files are gone; a run that finds the tenant again removes it again.
  applied_at       timestamptz,
  revoked_at       timestamptz
);
create index tenant_removals_slug on tenant_removals (slug);

grant select, insert, update (slug, requested_at, requested_by, erase_operators, applied_at, revoked_at)
  on tenant_removals to mycel_platform;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'mycel_removal') then
    create role mycel_removal nologin;
  end if;
end $$;
-- `set`, not `inherit`: the owner's own queries never carry these rights by accident (0016).
grant mycel_removal to current_user with set true, inherit false;
grant usage on schema public to mycel_removal;

create function tenant_removal_rights(tenant_table regclass) returns void
language plpgsql as $$
begin
  execute format('grant delete on %s to mycel_removal', tenant_table);
  execute format(
    'create policy tenant_removal on %s for delete to mycel_removal '
    'using (tenant_id = current_tenant_id())',
    tenant_table
  );
end $$;
revoke execute on function tenant_removal_rights(regclass) from public;

-- Every table that carries a tenant_id, partitions through their parent.
do $$
declare
  t regclass;
begin
  for t in
    select c.oid::regclass
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and not c.relispartition
      and exists (
        select 1 from pg_attribute a
        where a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
      )
    order by c.relname
  loop
    perform tenant_removal_rights(t);
  end loop;
end $$;

-- The tenant row itself, last. `tenants` has no tenant_id and no row level security (the row is
-- the tenant, and platform data), so a delete grant would reach every tenant's row. The role gets
-- one function instead, which removes the row of the transaction's tenant and no other; a row
-- that anything still refers to stays, by its foreign keys.
create function remove_current_tenant() returns boolean
language sql security definer set search_path = public as $$
  with gone as (delete from tenants where id = current_tenant_id() returning 1)
  select exists (select 1 from gone)
$$;
revoke execute on function remove_current_tenant() from public;
grant execute on function remove_current_tenant() to mycel_removal;
