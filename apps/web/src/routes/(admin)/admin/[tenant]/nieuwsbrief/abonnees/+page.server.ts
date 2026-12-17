// Subscribers: the people on one list, confirmed or still to confirm, searchable by the
// start of their address, a page at a time (`supporter.list`, as on Supporters). A subscriber is
// someone on a list, so the screen always shows one list: the one asked for, else the first; with
// one list there is nothing to choose. Only readers of `supporters:read` get here. The filter and
// the address stay in the query string and the use case (ADR 019 rule 7). No import yet.
// Paging follows the use case's cursor with the trail of earlier cursors, as on Supporters, so
// Previous is a link and works without JavaScript.
// Rejected: every supporter with a list filter that may be empty (petition signers are not
// subscribers) and the Supporters screen itself (it lives in the site admin's menu).
import { can, useCases } from '@mycel/core';
import { loaded } from '#lib/server/admin/admin-actions.js';
import { refuse } from '#lib/server/http/refuse.js';
import { welcomeOverview } from '#lib/server/mail/welcome.js';
import { runtime } from '#lib/server/runtime.js';
import type { PageServerLoad } from './$types';

const PAGE_SIZE = 50;
const TRAIL_MAX = 20;

export const load: PageServerLoad = async ({ parent, locals, url }) => {
  const { locale } = await parent();
  const principal = locals.principal!;
  if (!can(principal, 'supporters:read')) refuse(403);
  const param = (name: string, max: number) =>
    (url.searchParams.get(name) ?? '').trim().slice(0, max);
  const lists = (await loaded(welcomeOverview(principal, locale))).map((r) => ({
    id: r.list,
    label: r.label,
  }));
  const asked = param('list', 100);
  const list = asked || lists[0]?.id || '';
  if (list && !lists.some((l) => l.id === list)) lists.push({ id: list, label: list });
  const q = param('q', 254);
  const wanted = url.searchParams.get('status');
  const status = wanted === 'confirmed' || wanted === 'pending' ? wanted : '';
  const after = param('after', 60);
  const trail = param('trail', 61 * TRAIL_MAX)
    .split(',')
    .filter(Boolean);
  const page = list
    ? await loaded(
        runtime().invoker.run(useCases.listSupporters, principal, {
          limit: PAGE_SIZE,
          list,
          ...(q ? { q } : {}),
          ...(status ? { status } : {}),
          ...(after ? { after } : {}),
        })
      )
    : { supporters: [], total: 0, next: null };
  const href = (cursor: string, before: string[]) =>
    `?${new URLSearchParams({
      list,
      ...(q ? { q } : {}),
      ...(status ? { status } : {}),
      ...(cursor ? { after: cursor } : {}),
      ...(before.length ? { trail: before.join(',') } : {}),
    })}`;
  return {
    subscribers: page.supporters.map((s) => ({
      id: s.id,
      email: s.email,
      confirmed: s.lists.includes(list),
      firstSeen: s.firstSeen,
    })),
    total: page.total,
    lists,
    list,
    q,
    status,
    filtered: Boolean(q || status),
    paging: {
      ...(after ? { previous: href(trail.at(-1) ?? '', trail.slice(0, -1)) } : {}),
      ...(page.next
        ? { next: href(page.next, after ? [...trail, after].slice(-TRAIL_MAX) : []) }
        : {}),
    },
  };
};
