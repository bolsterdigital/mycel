-- 0114: the audio of a retained video (ADR 040 rule 2, MY-306 step 2; docs/reference/media.md).
--
-- One row per source version and encoding profile. `source_version` counts the retained original:
-- whatever replaces it raises the number, and the audio of the old one is then no longer the audio
-- of the video. `file_id` names the blob of the attempt that won, so an attempt that lost, or died
-- after writing, never touched a file somebody listens to. The other states keep a refusal, so the
-- hourly round does not decode a silent recording again. An export leaves the table and its files
-- out: they are made again from the original. No role deletes a video yet; when one does, the row
-- goes with it and `media.orphans` removes the file.
-- Rejected: columns on managed_video_uploads (that binding belongs to one library and does not
-- outlive it), and a row in `media` (the library would show it and hand out its address).

alter table managed_videos
  add column source_version integer not null default 1 check (source_version > 0);

create table managed_video_audio (
  tenant_id uuid not null,
  video_id uuid not null,
  source_version integer not null check (source_version > 0),
  profile text not null check (profile <> ''),
  state text not null check (state in ('ready', 'over-limit', 'no-audio', 'failed')),
  file_id uuid,
  bytes bigint check (bytes > 0),
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  duration_ms integer check (duration_ms > 0),
  updated_at timestamptz not null,
  primary key (tenant_id, video_id, source_version, profile),
  unique (tenant_id, file_id),
  foreign key (tenant_id, video_id) references managed_videos(tenant_id, id) on delete cascade,
  constraint managed_video_audio_ready check (
    case state
      when 'ready' then num_nulls(file_id, bytes, sha256, duration_ms) = 0
      when 'over-limit' then bytes is not null and num_nonnulls(file_id, sha256, duration_ms) = 0
      else num_nonnulls(file_id, bytes, sha256, duration_ms) = 0
    end)
);

alter table managed_video_audio enable row level security;
alter table managed_video_audio force row level security;
create policy tenant_isolation on managed_video_audio to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert, update, delete on managed_video_audio to mycel_app;
