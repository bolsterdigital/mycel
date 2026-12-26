// Who asks how a visitor arrived, when, and what a form then carries. `arrivalClassOf` in core has
// the classes and `e2e/lib/analytics/arrivals.ts` the field in the page.
import { describe, expect, it, vi } from 'vitest';
import { Invoker, anonymousPrincipal, buildRegistry, systemPrincipal, useCases } from '@mycel/core';
import { MemoryUnitOfWork, probeForm } from '@mycel/core/testing';
import { runtimeSource } from '../../../blocks/resolve.js';
import { withArrival } from './arrival.js';

const TENANT = '01900000-0000-7000-8000-00000000aaaa';
const FORM = '01900000-0000-7000-8000-00000000f0aa';
const visit = { referrer: 'https://www.google.com/', url: new URL('https://example.org/') };

async function page(arrivals: boolean) {
  const uow = new MemoryUnitOfWork();
  const invoker = new Invoker(buildRegistry(), uow);
  const admin = systemPrincipal(TENANT, 'test');
  await uow.run(admin, (ctx) => ctx.forms.insert(probeForm(FORM)));
  await invoker.run(useCases.updateAnalyticsSettings, admin, {
    baseVersion: 0,
    settings: { plausibleDomain: null, arrivals },
  });
  const reader = anonymousPrincipal(TENANT, ['content:read', 'forms:read', 'media:read']);
  const plain = runtimeSource({ invoker, uow, reader, defaultLocale: 'nl' });
  const run = vi.fn(uow.run.bind(uow));
  const asked = { run } as unknown as MemoryUnitOfWork;
  return { run, plain, source: withArrival(plain, { uow: asked, reader, visit }) };
}

describe('the arrival a form carries', () => {
  it('is the class of the visit, asked once and only for a page with a form', async () => {
    const { run, source, plain } = await page(true);
    expect(await source.itemPath(FORM, 'nl')).toBeNull();
    expect(run).not.toHaveBeenCalled();
    expect((await source.form(FORM))?.arrival).toBe('search');
    expect((await source.form(FORM))?.arrival).toBe('search');
    expect(run).toHaveBeenCalledTimes(1);
    // A form that is gone is still none, and a page without a visitor carries nothing.
    expect(await source.form(TENANT)).toBeNull();
    expect(await plain.form(FORM)).not.toHaveProperty('arrival');
  });

  it('is absent while the site records none', async () => {
    const { source } = await page(false);
    expect((await source.form(FORM))?.arrival).toBeNull();
  });
});
