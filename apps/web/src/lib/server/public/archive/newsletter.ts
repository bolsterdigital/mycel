// The links that lead a new subscriber on to the newsletter: its newest edition on the web and all
// of them. The page after a signup form and the one after the confirmation link both read them
// here, each only where there is something published behind it, so neither has a dead link.

import { anonymousPrincipal, contentPath, newsletterReading, readIn, Slug } from '@mycel/core';
import { fill, ui } from '../../../../i18n/index.js';
import { runtime } from '../../runtime.js';
import { sitePath, siteTenant, type Site } from '../../site.js';

/** What is published of the list's newsletter, with its links in the site's own paths. */
export async function newsletterLinks(site: Site, list: string, locale: string) {
  const visitor = anonymousPrincipal(siteTenant(site), ['content:read']);
  const { archive, latest } = await readIn(runtime().uow, visitor, (ctx) =>
    newsletterReading(ctx, list, locale)
  );
  const t = ui(locale);
  const href = (item: Parameters<typeof contentPath>[0]) =>
    sitePath(site, contentPath(item, locale, site.tenant.defaultLocale));
  return {
    name: archive?.title ?? null,
    latest: latest && {
      href: href(latest),
      label: fill(t('confirm.latest'), { title: latest.title }),
    },
    all: archive && { href: href(archive), label: t('public.edition.all') },
  };
}

/** `?list=` of an outcome page. Anyone can type one, so what is no list name is no list. */
export const listOf = (value: string | null): string | undefined => Slug.safeParse(value).data;
