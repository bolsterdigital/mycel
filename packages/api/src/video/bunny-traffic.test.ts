// The video traffic of a site from bunny.net (bunny-traffic.ts): which request it is, that the
// key travels in a header only, and that a site without a pull zone is not asked about.

import { describe, expect, it, vi } from 'vitest';
import { bunnyTraffic } from './bunny-traffic.js';

const tenantId = '039d7e18-89ae-4597-ab00-aeec8519cda6';
const other = 'f7f0cef5-0500-4ac4-a43c-63108f5d4b18';
const libraries = JSON.stringify([
  { tenantId, libraryId: '123', pullZoneId: '4567', apiKey: 'fixture-upload-secret' },
  { tenantId: other, libraryId: '124', apiKey: 'fixture-upload-secret' },
]);
const from = new Date('2026-12-01T00:00:00Z');
const to = new Date('2026-12-31T23:59:59.999Z');

describe('Bunny statistics', () => {
  it('is off without a key or without libraries', () => {
    expect(bunnyTraffic(libraries, undefined)).toBeUndefined();
    expect(bunnyTraffic(undefined, 'fixture-statistics-secret')).toBeUndefined();
  });

  it('reads the bytes of the site’s pull zone over the month', async () => {
    const request = vi.fn(async () => Response.json({ TotalBandwidthUsed: 123_456_789_012 }));
    const read = bunnyTraffic(libraries, 'fixture-statistics-secret', request as typeof fetch)!;
    expect(await read(tenantId, from, to)).toBe(123_456_789_012);
    const [url, init] = request.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      'https://api.bunny.net/statistics?pullZone=4567&dateFrom=2026-12-01&dateTo=2026-12-31&loadBandwidthUsed=true'
    );
    expect(url).not.toContain('secret');
    expect(init.headers).toMatchObject({ AccessKey: 'fixture-statistics-secret' });
    expect(init.redirect).toBe('error');
  });

  it('does not ask about a site without a pull zone, and passes a refusal on', async () => {
    const request = vi.fn(async () => new Response(null, { status: 401 }));
    const read = bunnyTraffic(libraries, 'fixture-statistics-secret', request as typeof fetch)!;
    expect(await read(other, from, to)).toBeNull();
    expect(request).not.toHaveBeenCalled();
    await expect(read(tenantId, from, to)).rejects.toThrow('Bunny statistics API returned 401');
  });
});
