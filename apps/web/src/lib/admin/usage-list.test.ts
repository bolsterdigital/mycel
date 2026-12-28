// The warning above the usage list: it stands from 80% of the supporter limit on,
// names both numbers, and is silent below, in both admin languages.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import type { TenantUsage } from '@mycel/core';
import UsageList from './UsageList.svelte';

const page = (used: number, max: number, locale = 'en') => {
  const usage: TenantUsage = {
    supporters: { used, max },
    mail: { usedThisMonth: 0, max: 10 },
    storage: { usedBytes: 0, maxBytes: 10 },
    video: { usedBytes: 3 * 1024 ** 3, maxBytes: 40 * 1024 ** 3 },
    traffic: { audioBytesThisMonth: 1024 ** 3, videoBytesThisMonth: 1024 ** 3 / 2 },
    operators: { used: 1, max: 5 },
    customDomains: { used: 0, max: 5 },
    admins: { invitationOpen: false, lastLoginAt: null },
    status: 'active',
  };
  return render(UsageList, { props: { usage, locale } }).body;
};

describe('usage list', () => {
  it('warns from 80% of the supporter limit on', () => {
    expect(page(799_999, 1_000_000)).not.toContain('ui-notice');
    expect(page(800_000, 1_000_000)).toMatch(/ui-notice warning/);
    expect(page(800_000, 1_000_000)).toContain('holds 800,000 supporters; its limit is 1,000,000.');
    expect(page(250, 250, 'nl')).toContain('heeft 250 supporters; de grens is 250.');
  });

  it('shows video beside storage with its limit, and what was sent this month without one', () => {
    const list = page(1, 10).replace(/<!--.*?-->/g, '');
    expect(list).toMatch(/<dt>Video<\/dt> <dd>3 GB of 40 GB</);
    expect(list).toMatch(/<dt>Audio and video sent this month<\/dt> <dd>1\.5 GB</);
    expect(page(1, 10, 'nl')).toContain('Audio en video verstuurd deze maand');
  });

  it('is a standing note, not a live region', () => {
    expect(page(9, 10)).not.toContain('role="status"');
  });
});
