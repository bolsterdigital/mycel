-- Merge the register of removed sites of one snapshot (ADR 015 rule 8) into the restored database,
-- read by restore-erasures.sh after it filled `tenant_removals_incoming`, a temporary table of the
-- same shape. One row out: registrations in the snapshot, new here, and newer than the row here.
--
-- Unlike the erasure registers this one is not append-only: a registration is applied, revoked or
-- asked again in the same row. So the newest state of a site wins, whichever snapshot is loaded
-- last: the later request, and for one request the revocation over the removal and the applied
-- row over the waiting one. A site whose removal was withdrawn therefore stays after a restore,
-- also when the full snapshot still says it has to go.
-- packages/db/src/operations/removal.conformance.test.ts runs this file on those cases.
-- Rejected: `on conflict do nothing` as for the erasures (an old row would hide a revocation, and
-- the restored site would be removed), and replacing the table (it would drop a revocation made
-- here between the two commands of the restore).
with merged as (
  insert into public.tenant_removals as here
    (id, slug, requested_at, requested_by, erase_operators, applied_at, revoked_at)
  select id, slug, requested_at, requested_by, erase_operators, applied_at, revoked_at
  from pg_temp.tenant_removals_incoming
  on conflict (id) do update set
    slug = excluded.slug,
    requested_at = excluded.requested_at,
    requested_by = excluded.requested_by,
    erase_operators = excluded.erase_operators,
    applied_at = excluded.applied_at,
    revoked_at = excluded.revoked_at
  where (excluded.requested_at, excluded.revoked_at is not null, excluded.applied_at is not null)
      > (here.requested_at, here.revoked_at is not null, here.applied_at is not null)
  -- A row this statement inserted has no xmax; one it updated carries its own transaction there.
  returning xmax = 0 as added)
select (select count(*) from pg_temp.tenant_removals_incoming)::int as registered,
       (count(*) filter (where added))::int as added,
       (count(*) filter (where not added))::int as renewed
from merged;
