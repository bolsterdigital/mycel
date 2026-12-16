-- An operator may bring an existing retry forward. Keep that scheduling change in the
-- subscription ledger with its own step so it cannot be mistaken for a failed charge.
alter table ledger_entries drop constraint ledger_entries_step_check;
alter table ledger_entries add constraint ledger_entries_step_check check (step in
  ('started', 'activated', 'renewed', 'charge-failed', 'paused', 'resumed',
   'cancel-at-period-end', 'cancelled', 'ended', 'amount-changed', 'retry-scheduled'));
