-- 0122: a crop may be suggested for the portrait on a person's card. A person has no item and no
-- revision, so a suggestion belongs to an item at a revision or to a person, never to both or to
-- neither, and only a crop belongs to a person. `block_id` then holds the portrait's media id: the
-- suggestion is out of date once the person has another portrait. Removing the person removes the
-- suggestion with it. No row changes. Rejected: a table of its own, which would split the quota,
-- the throttles and the retention over two places.
alter table assist_suggestions
  alter column item_id drop not null,
  alter column base_revision_id drop not null,
  add column person_id uuid,
  add constraint assist_suggestions_person
    foreign key (tenant_id, person_id) references people (tenant_id, id) on delete cascade,
  add constraint assist_suggestions_target check (
    (item_id is null) = (base_revision_id is null)
    and (item_id is null) <> (person_id is null)
    and (person_id is null or task = 'framing')
  );
create index assist_suggestions_person on assist_suggestions (tenant_id, person_id)
  where person_id is not null;
