-- 0123: the first steps on a site that came filled (docs/reference/starter.md). Core derives each of
-- them from the site itself; what is stored is only what the site cannot say later.
--
-- * `site_starter.steps`: per step the moment it was first found done, `{"petition": "2027-01-05T…"}`.
--   A view pass, a signature, a colleague or a logo can go again; what was done stays done. One
--   statement adds a moment and lets the one that is there win. Exported and imported with the row.
-- * `tenant_memberships.first_steps_hidden`: this member put the steps away on their own dashboard.
--   Not exported (export.ts strips it): how somebody keeps their screen is not site data.
--
-- Rejected: a column per step (the next set of examples has other steps, and each would be a
-- migration; core decides which there are, as it does for `result_mails.mail`), a table with a row
-- per step (two reads for one small answer about one row), and `launch_steps` (its steps are ticked
-- off by hand, with a name and a note).
alter table site_starter
  add column steps jsonb not null default '{}' check (jsonb_typeof(steps) = 'object');
grant update (steps) on site_starter to mycel_app;

alter table tenant_memberships add column first_steps_hidden boolean not null default false;
