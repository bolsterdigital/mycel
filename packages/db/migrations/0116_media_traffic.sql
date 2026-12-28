-- 0116: how many bytes of sound and video a site sent in a calendar month.
--
-- One row per site and UTC month with two sums. Sound is added by the web process as it leaves;
-- video is the video provider's own total for the month, written over the last one. Nothing here
-- says who asked for a file, when, or which file: a hoster pays for the sum, and a visit is
-- nobody's to keep. `signalled_at` remembers that the hoster heard of this month, so a restart of
-- the worker gives no second signal.
--
-- Rejected: a row per download or per day (a visitor's trace, and nothing a hoster needs), a
-- counter on `tenants` (mycel_app does not write there, and a month would overwrite the last),
-- and a row per kind (the signal is about their sum, which one row claims without a lock).

create table media_traffic (
  tenant_id     uuid not null references tenants(id),
  -- The first day of the month.
  month         date not null check (extract(day from month) = 1),
  audio_bytes   bigint not null default 0 check (audio_bytes >= 0),
  video_bytes   bigint not null default 0 check (video_bytes >= 0),
  signalled_at  timestamptz,
  primary key (tenant_id, month)
);

alter table media_traffic enable row level security;
alter table media_traffic force row level security;
create policy tenant_isolation on media_traffic to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert, update, delete on media_traffic to mycel_app;
