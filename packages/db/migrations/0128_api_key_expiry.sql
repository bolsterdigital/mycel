-- 0128 (ADR 002 rule 7): a key can end by itself, and a key the hoster issued always does.
--
-- `expires_at` is null for a key an administrator made: those work until they are revoked. The
-- hoster's key is recognised by who made it, the platform acting in the site's own transaction
-- (`created_by` = {"kind": "system", "job": "platform"}), and the database refuses one without an
-- end, whatever the code above it forgets.
--
-- Nobody gains a right. mycel_app inserts keys already and may update `last_used_at` and
-- `revoked_at` only (0007), so no use case can move an end. mycel_auth reads the whole row.
-- Rejected: deleting ended keys (the row is what an audit row and a revision point at), and a
-- table of its own for the hoster's keys (a second place to authenticate against).
alter table api_keys add column expires_at timestamptz;
alter table api_keys
  add constraint api_keys_expiry check (expires_at > created_at),
  add constraint api_keys_platform_expires
    check (expires_at is not null or created_by->>'job' is distinct from 'platform');
