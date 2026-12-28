// The month of traffic (traffic.ts): sound counted in memory reaches the month of the site that
// sent it, a write that fails is kept, the provider's total for video is taken over, and the
// hoster hears of a terabyte once per month, also after a restart.

import { describe, expect, it } from 'vitest';
import { noopLogger, systemPrincipal, TRAFFIC_SIGNAL_BYTES } from '@mycel/core';
import { FakeClock, MemoryUnitOfWork } from '@mycel/core/testing';
import { siteTraffic, trafficMeter, type VideoTrafficReader } from './traffic.js';

const A = '01900000-0000-7000-8000-00000000aaaa';
const B = '01900000-0000-7000-8000-00000000bbbb';

const setup = (at = '2026-12-28T12:00:00Z') => {
  const clock = new FakeClock(new Date(at));
  const uow = new MemoryUnitOfWork({ clock });
  const month = (tenantId: string, m: string) =>
    uow.run(systemPrincipal(tenantId, 'test'), (ctx) => ctx.traffic.month(m));
  return { clock, uow, month };
};

describe('the traffic meter', () => {
  it('writes what each site sent to its own month, once', async () => {
    const { clock, uow, month } = setup();
    const meter = trafficMeter({ uow, clock, log: noopLogger, intervalMs: 3_600_000 });
    meter.count(A, 1_000);
    meter.count(A, 250);
    meter.count(B, 7);
    meter.count(B, 0);
    await meter.flush();
    await meter.flush();
    expect(await month(A, '2026-12-01')).toEqual({ audio: 1_250, video: 0 });
    expect(await month(B, '2026-12-01')).toEqual({ audio: 7, video: 0 });
    // After midnight of the first, what is counted belongs to the new month.
    clock.current = new Date('2027-01-01T00:00:30Z');
    meter.count(A, 5);
    await meter.stop();
    expect(await month(A, '2027-01-01')).toEqual({ audio: 5, video: 0 });
    expect(await month(A, '2026-12-01')).toEqual({ audio: 1_250, video: 0 });
  });

  it('keeps what it could not write', async () => {
    const { clock, uow, month } = setup();
    let down = true;
    const failing = {
      run: ((principal, work) =>
        down
          ? Promise.reject(new Error('database gone'))
          : uow.run(principal, work)) as typeof uow.run,
    };
    const meter = trafficMeter({ uow: failing, clock, log: noopLogger, intervalMs: 3_600_000 });
    meter.count(A, 10);
    await meter.flush();
    meter.count(A, 1);
    down = false;
    await meter.stop();
    expect(await month(A, '2026-12-01')).toEqual({ audio: 11, video: 0 });
  });

  it('lets go of the sum of a site that was removed, and keeps one it cannot ask about', async () => {
    const { clock, uow } = setup();
    let runs = 0;
    const failing = {
      run: (() => {
        runs += 1;
        return Promise.reject(new Error('no such tenant'));
      }) as typeof uow.run,
    };
    const B = '00000000-0000-7000-8000-0000000000b2';
    const meter = trafficMeter({
      uow: failing,
      clock,
      log: noopLogger,
      intervalMs: 3_600_000,
      exists: (id) => (id === A ? Promise.resolve(false) : Promise.reject(new Error('down'))),
    });
    meter.count(A, 10);
    meter.count(B, 10);
    await meter.flush();
    expect(runs).toBe(2);
    // A is gone and is not tried again; B could not be asked about and is.
    await meter.stop();
    expect(runs).toBe(3);
  });
});

describe('one look at a site’s traffic', () => {
  it('takes over the provider’s total and signals once when the month passes a terabyte', async () => {
    const { clock, uow, month } = setup();
    let total = 400 * 1000 ** 3;
    const asked: [string, string, string][] = [];
    const video: VideoTrafficReader = async (tenantId, from, to) => {
      asked.push([tenantId, from.toISOString(), to.toISOString()]);
      return tenantId === A ? total : null;
    };
    const look = siteTraffic({ uow, clock, video });
    await uow.run(systemPrincipal(A, 'test'), (ctx) =>
      ctx.traffic.add('2026-12-01', 'audio', 500 * 1000 ** 3)
    );
    expect(await look(A)).toBeNull();
    expect(asked).toEqual([[A, '2026-12-01T00:00:00.000Z', '2026-12-31T23:59:59.999Z']]);
    expect(await month(A, '2026-12-01')).toEqual({
      audio: 500 * 1000 ** 3,
      video: 400 * 1000 ** 3,
    });

    total = 500 * 1000 ** 3;
    expect(await look(A)).toEqual({ audio: 500 * 1000 ** 3, video: 500 * 1000 ** 3 });
    expect(TRAFFIC_SIGNAL_BYTES).toBe(1000 ** 4);
    // No second one in the same month, from this process or from one started later.
    total = 900 * 1000 ** 3;
    expect(await look(A)).toBeNull();
    expect(await siteTraffic({ uow, clock, video })(A)).toBeNull();
    // A site without video, and a neighbour below the mark, give none.
    expect(await look(B)).toBeNull();
    expect(await month(B, '2026-12-01')).toEqual({ audio: 0, video: 0 });

    // On the first day the month before is read once more; the new month signals on its own.
    clock.current = new Date('2027-01-01T08:00:00Z');
    asked.length = 0;
    total = 1_200 * 1000 ** 3;
    expect(await look(A)).toEqual({ audio: 0, video: total });
    expect(asked.map((a) => a[1])).toEqual([
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    ]);
    expect((await month(A, '2026-12-01')).video).toBe(total);
  });

  it('counts sound alone where no provider is asked', async () => {
    const { clock, uow } = setup();
    await uow.run(systemPrincipal(A, 'test'), (ctx) =>
      ctx.traffic.add('2026-12-01', 'audio', 1000 ** 4)
    );
    expect(await siteTraffic({ uow, clock })(A)).toEqual({ audio: 1000 ** 4, video: 0 });
  });
});
