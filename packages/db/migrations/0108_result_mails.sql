-- Mails about results (ADR 044 rule 1).
--
-- * `result_mails`: one row per message made, by mail and subject (`closing` and the campaign),
--   written in the transaction that publishes its outbox event. The primary key is what makes a
--   report go out once, also when two workers look at the same moment. A campaign that takes part
--   again loses its row, hence the delete. No operator or supporter: who received a mail is in
--   `mail_sends`.
-- * `tenant_memberships.result_mails_off`: the mails this member switched off on this site. What is
--   off, not what is on, so a mail added later is on for everybody. Not exported (export.ts strips
--   it): a choice about one's own inbox is not site data.
--
-- Rejected: `reported_at` on `campaigns` (a milestone and a month have no row to put it on), and a
-- table of preferences (a second key to keep in step with the membership it belongs to). `mail` has
-- no check on its values: core decides which mails there are, and each one would need a migration.
create table result_mails (
  tenant_id uuid not null references tenants(id),
  mail      text not null check (mail ~ '^[a-z][a-z-]{1,31}$'),
  subject   text not null check (char_length(subject) between 1 and 100),
  made_at   timestamptz not null,
  primary key (tenant_id, mail, subject)
);

alter table result_mails enable row level security;
alter table result_mails force row level security;
create policy tenant_isolation on result_mails to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert, delete on result_mails to mycel_app;

alter table tenant_memberships add column result_mails_off text[] not null default '{}';
