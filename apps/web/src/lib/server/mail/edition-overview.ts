// The edition overview works on the revision an editor saw (ADR 026). Each panel changes
// only its own fields; the registry merges the result with intervening saves. Rejected: a
// second newsletter document or a partial save that bypasses the content registry.
import { can, inboxPreview, isUuid, readinessIssues, useCases, type Principal } from '@mycel/core';
import { loaded } from '../admin/admin-actions.js';
import { refuse, refusalOf } from '../http/refuse.js';
import { runtime } from '../runtime.js';
import {
  emailSite,
  refusalOutcome,
  signupLists,
  type NewsletterOutcome,
  type NewsletterTenant,
} from './newsletter.js';
import { newsletterFrom } from './sender.js';

export async function readEdition(principal: Principal, itemId: string, revisionId?: string) {
  if (!isUuid(itemId)) refuse(404);
  const { item, revision } = await loaded(
    runtime().invoker.run(useCases.getItem, principal, {
      itemId,
      ...(revisionId ? { revisionId } : {}),
    })
  );
  const doc = revision.document;
  if (doc.type !== 'article' || doc.profile !== 'edition') refuse(404);
  return { item, revision, doc };
}

export async function overviewOf(
  principal: Principal,
  tenant: NewsletterTenant,
  itemId: string,
  work: string,
  ui: string
) {
  const { item, revision, doc } = await readEdition(principal, itemId);
  const invoker = runtime().invoker;
  const { editions, schedule } = await loaded(
    invoker.run(useCases.listEditions, principal, { itemId })
  );
  const lists = await signupLists(principal, ui);
  const email = doc.delivery.email;
  const selected = email?.listId ?? '';
  const label = lists.find((l) => l.id === selected)?.label ?? selected;
  const last = editions[0] ?? null;
  const issues = readinessIssues(doc, work);
  let recipients: number | null = null;
  let skipped = last?.skipped ?? 0;
  if (selected && can(principal, 'supporters:read'))
    recipients = (
      await loaded(
        invoker.run(useCases.listSupporters, principal, {
          list: selected,
          status: 'confirmed',
          limit: 1,
        })
      )
    ).total;
  const canSend = can(principal, 'mailing:send') && can(principal, 'content:publish');
  let refusal: NewsletterOutcome | null = null;
  if (!last && selected && !issues.length) {
    try {
      const mail = await invoker.run(useCases.getEdition, principal, {
        itemId,
        locale: work,
        site: await emailSite(principal, tenant),
      });
      ({ recipients, skipped } = mail);
    } catch (error) {
      refusal = refusalOutcome(refusalOf(error));
    }
  }
  // Core refuses the send of a site that may send none; the preview needs no sender, so that
  // reason is asked here.
  const sending = await newsletterFrom(principal, tenant);
  return {
    item,
    revisionId: revision.id,
    work,
    locales: doc.locales,
    title: doc.title[work] ?? '',
    subject: email?.subject[work] ?? '',
    preheader: email?.preheader?.[work] ?? '',
    previewLine: inboxPreview(email?.preheader?.[work], doc.lead?.[work]),
    lead: doc.lead?.[work] ?? '',
    web: doc.delivery.web,
    selected,
    label,
    lists,
    recipients,
    skipped,
    last,
    schedule,
    issues,
    siteRefusal: sending.refusal,
    canSend,
    canTest: can(principal, 'mailing:send') && principal.actor.kind === 'operator',
    canWrite:
      can(principal, 'content:write') &&
      (!schedule || !!schedule.failure || can(principal, 'mailing:send')),
    canWithdraw: can(principal, 'mailing:send'),
    ready:
      !!selected &&
      !issues.length &&
      !refusal &&
      !sending.refusal &&
      recipients !== null &&
      recipients > 0,
    sender: sending.sender,
    from: sending.from,
    replyTo: sending.mail.value.replyTo,
    canSetSender: can(principal, 'tenant:admin'),
    dailyMax: sending.dailyMax,
  };
}

export function localizedEdit(
  values: Record<string, string> | undefined,
  locale: string,
  value: string
) {
  const next = { ...values };
  if (value) next[locale] = value;
  else delete next[locale];
  return next;
}
