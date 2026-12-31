-- 0130 (ADR 045 rule 13): the latest signatures and gifts of one campaign, newest first, for the
-- live tally of the announcement bar. Without these the database sorts every participation of the
-- campaign to find a handful. The indexes of 0051 and 0075 stay: they are what the count reads,
-- and they are smaller. Rejected: a table of recent acts, a second record beside the rows.
create index campaign_participations_recent
  on campaign_participations (tenant_id, campaign_id, confirmed_at desc)
  where withdrawn_at is null;
create index payments_campaign_recent on payments (tenant_id, campaign_id, paid_at desc)
  where campaign_id is not null and status = 'paid';
