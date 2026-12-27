-- 0112: mail the provider refused with certainty (ADR 019 rule 6; docs/reference/mail.md).
--
-- A full quota or a throttled account is an answer: the provider took nothing. Such an attempt
-- needs no look in the listing and is no attempt that failed, so the mail waits for days instead
-- of being given up within the hour. `refused_at` says the last attempt was refused; the next
-- claim clears it, so an attempt whose answer is lost is unknown again. A mail given up after its
-- attempts provably never arrived has it too: offering that one again needs no look either. `refused_since` is the
-- first refusal and says how long the mail has waited. State stays derived, no status column.
-- Rejected: reading the refusal back from `last_error` (free text of a provider decides nothing),
-- and `created_at` for the wait (a mail an administrator offers again starts a new one).

alter table mail_sends
  add column refused_at timestamptz,
  add column refused_since timestamptz,
  add constraint mail_sends_refused_since check (refused_at is null or refused_since is not null);
