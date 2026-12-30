-- 0125: the MP3 uploaded for an episode (ADR 046 rules 3, 4 and 7; docs/reference/media.md).
--
-- One row per file. Its bytes are blobs of `part_bytes` each, in order, under the id; `parts` holds
-- the SHA-256 of every part received, so its length says where an upload goes on. `scan` is the
-- measurement between two parts. Once the last one is in, `duration_ms` is known and `scan` is gone:
-- that is what ready means. `bytes` is the whole file from the start and counts as storage at once.
--
-- An article names a file in its document (`podcast.audioId`), so the link lives in the revision and
-- `content_block_refs` gains a type for it. The daily sweep drops a row that no revision names.
--
-- Rejected: a row in `media` (the library would show it and `/media` would give it an address that
-- outlives the episode), a foreign key to an article (a duplicate of the article names the same
-- file) and a table of parts (they are never read apart from their file).
create table episode_audio (
  tenant_id    uuid not null references tenants(id),
  id           uuid not null,
  filename     text not null check (filename <> ''),
  bytes        bigint not null check (bytes > 0),
  part_bytes   integer not null check (part_bytes > 0),
  parts        text[] not null default '{}',
  scan         jsonb check (jsonb_typeof(scan) = 'object'),
  duration_ms  integer check (duration_ms > 0),
  created_at   timestamptz not null,
  updated_at   timestamptz not null,
  primary key (tenant_id, id),
  constraint episode_audio_ready check (
    num_nonnulls(scan, duration_ms) = 1
    and (cardinality(parts) = ceil(bytes::numeric / part_bytes)) = (duration_ms is not null)
  )
);

alter table episode_audio enable row level security;
alter table episode_audio force row level security;
create policy tenant_isolation on episode_audio to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert, update, delete on episode_audio to mycel_app;
select tenant_removal_rights('episode_audio');

alter table content_block_refs drop constraint content_block_refs_type_check;
alter table content_block_refs add constraint content_block_refs_type_check
  check (type in ('form', 'item', 'author', 'section', 'media', 'person', 'person_group',
    'campaign', 'video', 'podcast', 'episode_audio'));
