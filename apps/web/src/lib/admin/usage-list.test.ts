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
    operators: { used: 1, max: 5 },
    customDomains: { used: 0, max: 5 },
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

  it('is a standing note, not a live region', () => {
    expect(page(9, 10)).not.toContain('role="status"');
  });
});
