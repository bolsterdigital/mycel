-- 0132 (ADR 012 rule 1, amended 2026-12-28): an article stands in zero to five sections, so its row
-- in the search index names them all. The order is the editor's; nothing here reads it.
--
-- The rows take the list from their own `section_id` (0094), which holds what their published
-- revision names: an older revision has one section and keeps that shape, core reads it as a list
-- of one. `section_id` goes, because a second copy could contradict the list. Like 0094 the column
-- has no foreign key, and forced RLS is lifted for the update alone; it reads one table, so every
-- row keeps its tenant.
--
-- Rejected: a table of sections per row (the facets read a handful of ids of rows they already
-- hold), and a GIN index on the list (a search narrows by its words first).

alter table content_search add column section_ids uuid[] not null default '{}';

-- backfill:begin
alter table content_search no force row level security;
update content_search set section_ids = array[section_id] where section_id is not null;
alter table content_search force row level security;
-- backfill:end

alter table content_search drop column section_id;
