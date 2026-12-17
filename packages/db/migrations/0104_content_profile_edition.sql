-- The article profile 'edition' (ADR 042 rule 1): a newsletter edition is an article with a
-- profile, as an event is a page with one. The names grow, and the rule "a profile is a page's"
-- becomes "each profile belongs to its type", so an edition is never a page and an event never an
-- article. No data changes. Rejected: a separate column for the article's profile, which every
-- listing and the item record would have to read beside this one.
alter table content_items drop constraint content_items_profile_check;
alter table content_items drop constraint content_items_check1;
alter table content_items add constraint content_items_profile_check
  check (profile in ('event', 'zone', 'dossier', 'vacancy', 'edition'));
alter table content_items add constraint content_items_profile_type_check
  check (profile is null or (profile = 'edition') = (type = 'article'));
