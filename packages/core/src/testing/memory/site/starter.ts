// A site's starter row in memory, and what a member put away of it, the twin of
// packages/db/src/starter/repository.ts.

import { issuedByHoster } from '../../../operators/hoster-keys.js';
import type { Actor } from '../../../principal.js';
import { STARTER_SENDER, type StarterRecord } from '../../../starter/model.js';
import type { StarterRepository } from '../../../starter/ports.js';
import type { TenantStore } from '../store.js';

const hosterKeys = (s: TenantStore) => [...s.apiKeys.values()].filter(issuedByHoster);
const sentByHoster = (s: TenantStore, actor: Actor) =>
  'keyId' in actor && hosterKeys(s).some((key) => key.id === actor.keyId);
const archivePages = (s: TenantStore) =>
  new Set([...s.mailArchives.values()].map((archive) => archive.pageId));
const oldestFirst = (a: { id: string; createdAt: Date }, b: { id: string; createdAt: Date }) =>
  +a.createdAt - +b.createdAt || (a.id < b.id ? -1 : 1);

/** The record of a site whose first page came from a key of the hoster. */
function filledByHoster(s: TenantStore): StarterRecord | null {
  const archives = archivePages(s);
  const [first] = [...s.items.values()].filter(({ id }) => !archives.has(id)).sort(oldestFirst);
  const revision = [...s.revisions.values()]
    .filter(({ itemId }) => itemId === first?.id)
    .sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  if (!first || !revision || !sentByHoster(s, revision.actor)) return null;
  const { createdAt, defaultLocale: locale } = first;
  return {
    ...{ pack: 'hoster', locale, topic: null, state: 'placed', steps: {} },
    ...{ requestedAt: createdAt, settledAt: createdAt },
  };
}

export const memoryStarter = (s: TenantStore): StarterRepository => ({
  get: async () => structuredClone(s.starter ?? filledByHoster(s)),
  async request({ pack, locale, topic }, at) {
    if (s.starter && s.starter.state !== 'failed') return false;
    s.starter = {
      ...{ pack, locale, topic, state: 'queued', requestedAt: at, settledAt: null },
      steps: s.starter?.steps ?? {},
    };
    return true;
  },
  async settle(state, at) {
    if (s.starter?.state !== 'queued') return false;
    s.starter = { ...s.starter, state, settledAt: at };
    return true;
  },
  async examples() {
    if (s.starter?.state === 'queued') return [];
    const settledAt = s.starter?.settledAt;
    const others = new Set([
      ...s.trashedItems.keys(),
      ...archivePages(s),
      ...[...s.revisions.values()]
        .filter(({ actor }) => actor.kind !== 'system' || actor.job !== STARTER_SENDER)
        .filter(({ actor }) => !sentByHoster(s, actor))
        .map((revision) => revision.itemId),
    ]);
    return [...s.items.values()]
      .filter(({ id, createdAt }) => {
        const came =
          (settledAt && createdAt <= settledAt) ||
          hosterKeys(s).some((k) => k.createdAt <= createdAt && createdAt <= k.expiresAt!);
        return came && !others.has(id);
      })
      .sort(oldestFirst)
      .map(({ id, type, slug, title, defaultLocale }) =>
        structuredClone({ id, type, slug, title, defaultLocale })
      );
  },
  async keepSteps(steps, at) {
    s.starter ??= filledByHoster(s);
    if (s.starter?.state !== 'placed') return {};
    const found = Object.fromEntries(steps.map((step) => [step, at]));
    s.starter = { ...s.starter, steps: { ...found, ...s.starter.steps } };
    return structuredClone(s.starter.steps);
  },
  async stepsHidden(operatorId) {
    const member = s.members.get(operatorId);
    return member ? (member.firstStepsHidden ?? false) : null;
  },
  async hideSteps(operatorId, hidden) {
    const member = s.members.get(operatorId);
    if (member) member.firstStepsHidden = hidden;
    return member !== undefined;
  },
});
