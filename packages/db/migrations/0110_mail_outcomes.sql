-- What became of a mail after the provider accepted it (ADR 010 rule 8, ADR 005 rule 4).
--
-- * `outcome` and `outcome_at` on a send: the address bounced for good, or the reader reported the
--   mail. Null is "nothing heard". Written once, by the hourly reading of the provider's listing,
--   which finds a send by the provider's id; hence the index.
-- * `mail_block` on a supporter, `{ "reason": ..., "since": ... }`: bulk mail to the address stops.
--   It is a fold over `email.bounced` and `email.complained` in the log, like the lists beside it,
--   so it travels, exports and rebuilds with them. Erasure clears it with the rest of the row.
-- * `skipped` on an edition: the confirmed members left out because of a block when it was sent.
--   Immutable like `recipients`.
--
-- Existing rows heard nothing and skipped nobody, so nothing is rewritten.
--
-- Rejected: a table of suppressed addresses or their hashes (a second place for every erasure,
-- export and import to find, and nothing to show at the person), and dropping the consent of an
-- address that bounces (a full or closed mailbox is not a withdrawal, ADR 003).
alter table mail_sends
  add column outcome text check (outcome in ('bounced', 'complained')),
  add column outcome_at timestamptz,
  add constraint mail_sends_outcome_at check ((outcome is null) = (outcome_at is null));
create index mail_sends_provider on mail_sends (tenant_id, provider_id)
  where provider_id is not null;

alter table supporters add column mail_block jsonb
  check (jsonb_typeof(mail_block) = 'object');
grant update (mail_block) on supporters to mycel_erasure;

alter table mail_editions add column skipped integer not null default 0 check (skipped >= 0);
