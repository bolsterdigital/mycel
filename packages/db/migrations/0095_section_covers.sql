-- Section covers share the tenant's media library. The use case maintains live usages so that
-- trashing obeys the same rules as document images. Existing sections start without cover or links.
alter table sections
  add column image_id uuid,
  add column image_placement jsonb,
  add column links jsonb not null default '[]',
  add foreign key (tenant_id, image_id) references media (tenant_id, id);

create index sections_cover on sections (tenant_id, image_id) where image_id is not null;
