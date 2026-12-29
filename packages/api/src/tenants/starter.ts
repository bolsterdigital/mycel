// What the examples of a new site need besides the core: the photos, which come with the
// installation as files, and `mycel tenants starter`, which asks for them and waits until the
// worker has placed them. The photos sit beside `dist`
// (`packages/api/starter/<topic>/<photo>.avif`), at the same distance from here in a checkout and
// in the image, which copies that directory on its own.
// Rejected: fetching them when a site asks (a site would then depend on somebody else's server and
// on an address that may be gone), and bytes in a module (a megabyte per topic read at every start).

import { readFile } from 'node:fs/promises';
import {
  requestStarter,
  systemPrincipal,
  type IdentityStore,
  type LoadStarterPhoto,
  type StarterRecord,
  type TenantInfo,
  type UnitOfWork,
} from '@mycel/core';

export const STARTER_PHOTOS = new URL('../../starter/', import.meta.url);

/** The photo's file; `topic` and `photo` are names from the core, never from a request. */
export const loadStarterPhoto: LoadStarterPhoto = async (topic, photo) =>
  new Uint8Array(
    await readFile(new URL(`${topic.replaceAll('_', '-')}/${photo}.avif`, STARTER_PHOTOS))
  );

/** How long a waiting site is followed: longer than a site takes, three attempts included. */
const PATIENCE_MS = 10 * 60_000;

/**
 * The site's row once the worker has settled it, read every second; null when nobody did within
 * `patienceMs`. The request stays in the queue then, so nothing is lost.
 */
export async function awaitStarter(
  read: () => Promise<StarterRecord | null>,
  { patienceMs = PATIENCE_MS, everyMs = 1000 }: { patienceMs?: number; everyMs?: number } = {}
): Promise<StarterRecord | null> {
  const until = Date.now() + patienceMs;
  for (;;) {
    const row = await read();
    if (row && row.state !== 'queued') return row;
    if (Date.now() >= until) return null;
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
}

/**
 * Ask for the examples of `site` and wait for them. `asked` is the input as its file holds it; the
 * site's own name and first language fill in for one that leaves them out. Says what happens, and
 * answers whether the site has its examples; a refusal is thrown as the use-case error it is.
 */
export async function fillSite(
  { uow, identity }: { uow: UnitOfWork; identity: Pick<IdentityStore, 'tenantAccess'> },
  site: Pick<TenantInfo, 'id' | 'slug' | 'name' | 'defaultLocale' | 'locales'>,
  asked: object,
  say: (line: string) => void,
  wait?: Parameters<typeof awaitStarter>[1]
): Promise<boolean> {
  const principal = systemPrincipal(site.id, 'cli', await identity.tenantAccess(site.id));
  const input = { name: site.name, locale: site.defaultLocale, ...asked };
  const row = await uow.run(principal, (ctx) => requestStarter(ctx, site, input));
  if (row.state === 'placed') {
    say(
      `${site.slug}\thas had its examples since ${row.settledAt!.toISOString()}; nothing changed`
    );
    return true;
  }
  say(`${site.slug}\tin the queue; the worker needs a minute or two`);
  const done = await awaitStarter(() => uow.run(principal, (ctx) => ctx.starter.get()), wait);
  if (done?.state === 'placed') say(`${site.slug}\tfilled with its examples`);
  else if (done)
    say(`${site.slug}\tfailed: the worker's log says why; ask again and it finishes what is there`);
  else say(`${site.slug}\tstill waiting: is the worker running? The request stays in the queue`);
  return done?.state === 'placed';
}
