-- Vacancies use the existing page lifecycle. Only the allowed profile names change.
alter table content_items drop constraint content_items_profile_check;
alter table content_items add constraint content_items_profile_check
  check (profile in ('event', 'zone', 'dossier', 'vacancy'));
