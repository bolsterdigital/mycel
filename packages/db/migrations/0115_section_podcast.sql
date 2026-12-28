-- 0115: the podcast of a section (ADR 040 rule 1, MY-306 step 2; docs/reference/content-model.md).
--
-- `{ enabled, category, explicit, support }`, or null for a section that never had one, so every
-- existing section stays off. It is a column of the section because the switch is written on the
-- section's own `updated_at` (ADR 027 rule 5), and the policy of `sections` covers it.
-- Rejected: a table of its own, one row per section for four values that are read with it.

alter table sections
  add column podcast jsonb check (jsonb_typeof(podcast) = 'object');
