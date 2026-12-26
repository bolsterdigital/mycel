-- How a visitor reached the page an act was done on (ADR 044 rules 4 to 7).
--
-- * `arrival` on a submission, and from there on the participation, the first payment and the
--   subscription of the same act: `{ "class": ..., "editionId"?: ... }`. Null means unknown,
--   which holds for every existing row, so nothing is rewritten. Core owns the list of classes;
--   the check only keeps out what is not a small object, so no referring address fits by accident.
-- * `mycel_app` sets it on a submission and a participation (it may update payments and
--   subscriptions already).
-- * Erasure clears it. A submission and a participation go as rows; a payment and a subscription
--   stay for the books and lose it with the supporter. A payment that names nobody yet is found by
--   the submission that goes, and its subscription through the payment, hence the selects.
--
-- Rejected: a table of arrivals keyed by act (a second row for every erasure, retention run and
-- import to keep in step), and a column per part (a class and an edition always change together).
alter table form_submissions add column arrival jsonb
  check (jsonb_typeof(arrival) = 'object' and pg_column_size(arrival) <= 200);
alter table campaign_participations add column arrival jsonb
  check (jsonb_typeof(arrival) = 'object' and pg_column_size(arrival) <= 200);
alter table payments add column arrival jsonb
  check (jsonb_typeof(arrival) = 'object' and pg_column_size(arrival) <= 200);
alter table subscriptions add column arrival jsonb
  check (jsonb_typeof(arrival) = 'object' and pg_column_size(arrival) <= 200);

grant update (arrival) on form_submissions to mycel_app;
grant update (arrival) on campaign_participations to mycel_app;

grant select (submission_id, subscription_id, arrival), update (arrival)
  on payments to mycel_erasure;
grant select (arrival), update (arrival) on subscriptions to mycel_erasure;
