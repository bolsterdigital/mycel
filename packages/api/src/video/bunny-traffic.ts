// What a site's videos cost in traffic, from bunny.net's own count: the statistics of the pull
// zone under the site's video library, over a span of days.
//
// A library's own key cannot read this: the Stream API tells views and watch time, never bytes.
// So the installation holds one more key, BUNNY_STATISTICS_KEY, a scoped account key with the
// permission `PullZone.Statistics` on the libraries' pull zones and nothing else, and each
// binding in BUNNY_VIDEO_LIBRARIES names its `pullZoneId`. Without either, video traffic is
// simply not known and nothing else changes.
//
// Rejected: the full account key (it can delete every zone, to read one number), the pull zone's
// `MonthlyBandwidthUsed` (the docs do not say which month it resets with), and an estimate from
// watch time (a guess that the dashboard would contradict).

import { z } from 'zod';
import type { VideoTrafficReader } from '../traffic.js';

const Zones = z.array(
  z.object({ tenantId: z.uuid(), pullZoneId: z.string().regex(/^\d+$/).optional() })
);
const Statistics = z.object({ TotalBandwidthUsed: z.number().int().nonnegative() });

/** `YYYY-MM-DD`: the statistics count per UTC day. */
const day = (at: Date) => at.toISOString().slice(0, 10);

export function bunnyTraffic(
  libraries: string | undefined,
  key: string | undefined,
  request = fetch
): VideoTrafficReader | undefined {
  if (!libraries || !key) return undefined;
  // The video adapter has refused a malformed list before this reads it.
  const zones = new Map(
    Zones.parse(JSON.parse(libraries)).flatMap((b) =>
      b.pullZoneId ? [[b.tenantId, b.pullZoneId] as const] : []
    )
  );
  return async (tenantId, from, to) => {
    const pullZone = zones.get(tenantId);
    if (!pullZone) return null;
    const query = new URLSearchParams({
      pullZone,
      dateFrom: day(from),
      dateTo: day(to),
      loadBandwidthUsed: 'true',
    });
    const response = await request(`https://api.bunny.net/statistics?${query}`, {
      headers: { AccessKey: key, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`Bunny statistics API returned ${response.status}`);
    return Statistics.parse(await response.json()).TotalBandwidthUsed;
  };
}
