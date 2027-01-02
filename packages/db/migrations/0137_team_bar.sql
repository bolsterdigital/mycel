-- 0137 (ADR 047 rule 11): a member can put the team's bar on the site away. That is kept on the view
-- pass, because the pass is why the bar is there: it is the choice of one browser, it ends when the
-- pass does, and the site's address still learns nothing about whose it is.
--
-- Besides redeeming a code (0117) this is the one change mycel_app makes to a row. Every existing
-- pass shows the bar.
--
-- Rejected: a cookie of its own (a second one to set, explain and end together with the pass), and a
-- column on `tenant_memberships` (the site's address does not know the operator, ADR 047 rule 6).
alter table site_passes add column bar_hidden boolean not null default false;
grant update (bar_hidden) on site_passes to mycel_app;
