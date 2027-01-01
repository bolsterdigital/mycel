// Who a site's newsletters are from and where the answers go: a name, the part before the @ of the
// site's own sending domain, and a reply address. One document per site on the settings row, each
// field empty until somebody chose it; empty follows the site's name and the installation's
// address, so a site that never opened the screen sends as it did before.
//
// The domain is no part of it. It is proven by DNS (service.ts) and may lapse, and an address that
// named one would then promise a sender the mail no longer has. Without a domain of its own a site
// sends from the address all sites of the installation share, so its own part before the @ waits.
//
// Read when a mail is built, never stored with an edition: a wrong reply address is mended for the
// mails that are still waiting. Rejected: a sender per list or per edition (the first site has one
// of each, and an address is proven per site, not per list), and columns on `sending_domains`,
// which go with the domain and are not exported, while a name and a reply address are the site's.

import { z } from 'zod';
import { UseCaseError } from '../../errors.js';
import type { TransactionContext } from '../../ports.js';
import { defineUseCase } from '../../registry.js';
import { EmailAddress } from '../../util/email.js';
import type { MailAddress, MailMessage } from '../ports.js';
import { bulkAddress, bulkRoute, siteSender } from './model.js';
import type { SendingDomainRow } from './ports.js';
import '../../theme/ports.js';

/** Letters and digits with single separators between them: what every mailbox provider takes. */
const LOCAL_PART = /^[a-z0-9]+(?:[._+-][a-z0-9]+)*$/;

export const MailSender = z
  .object({
    /** The name in the reader's inbox; null is the site's own name. */
    name: z
      .string()
      .trim()
      .min(1)
      .max(100)
      // A line break or another control character has no place in a mail header.
      .regex(/^\P{Cc}*$/u, 'mailing.sender.name.invalid')
      .nullable(),
    /** What stands before the @ of the site's own sending domain; null is the installation's. */
    localPart: z
      .string()
      .trim()
      .toLowerCase()
      .max(64, 'mailing.sender.local-part.invalid')
      .regex(LOCAL_PART, 'mailing.sender.local-part.invalid')
      .nullable(),
    /** Where an answer goes; null is the address the mail came from. */
    replyTo: EmailAddress.max(320).nullable(),
  })
  .strict();
export type MailSender = z.infer<typeof MailSender>;
export const DEFAULT_MAIL_SENDER: MailSender = { name: null, localPart: null, replyTo: null };

/** The fields of a message that say who it is from. */
export type SenderFields = Pick<MailMessage, 'from' | 'replyTo'>;

const fieldsOf = (
  email: string,
  sender: Pick<MailSender, 'name' | 'replyTo'>,
  site: { name: string }
): SenderFields => ({
  from: { email, name: sender.name ?? site.name },
  ...(sender.replyTo && { replyTo: { email: sender.replyTo } }),
});

/**
 * Who a bulk mail of this site is from, or null when the site may send none. `installation` is
 * MAIL_FROM. Every bulk mail asks this, for a send and a retry alike.
 */
export async function newsletterSender(
  ctx: TransactionContext,
  installation: MailAddress,
  site: { name: string },
  domain: SendingDomainRow | null
): Promise<SenderFields | null> {
  const { value } = await ctx.siteSettings.mailSender();
  const route = bulkRoute(ctx.bulkMail, domain);
  const email = bulkAddress(installation.email, route, domain, value.localPart);
  return email === null ? null : fieldsOf(email, value, site);
}

/**
 * Who a test of such a mail is from. It goes out on its own, so from the installation's address,
 * also where the site cannot mail a list yet; the name and the reply address are the real ones, so
 * whoever tries it can answer it and see where that lands.
 */
export async function newsletterTestSender(
  ctx: TransactionContext,
  installation: MailAddress,
  site: { name: string }
): Promise<SenderFields> {
  const { value } = await ctx.siteSettings.mailSender();
  return fieldsOf(siteSender(installation, site).email, value, site);
}

const version = z.number().int().nonnegative();
const SenderState = z.object({ version, value: MailSender });

export const getMailSender = defineUseCase({
  name: 'mailing.sender.get',
  kind: 'query',
  description:
    "Who this site's newsletters are from: the name (`null`: the site's name), the part before the @ of its own sending domain (`null`: that of the installation's address; not used while the site has no verified domain) and the address answers go to (`null`: the address the mail came from). `mailing.domain.get` says which domain that is.",
  requires: 'content:read',
  input: z.object({}).strict(),
  output: SenderState,
  examples: [{ input: {} }],
  handler: async (ctx) => ctx.siteSettings.mailSender(),
});

export const updateMailSender = defineUseCase({
  name: 'mailing.sender.update',
  kind: 'command',
  description:
    "Set who this site's newsletters are from, at a known version; holds for every newsletter, announcement and welcome mail that goes out from now on, also one that is already waiting. The domain itself is set up with `mailing.domain.add`.",
  requires: 'tenant:admin',
  input: z.object({ baseVersion: version, sender: MailSender }).strict(),
  output: SenderState,
  examples: [
    {
      input: {
        baseVersion: 0,
        sender: { name: 'Example', localPart: 'news', replyTo: 'hello@example.org' },
      },
    },
  ],
  async handler(ctx, { baseVersion, sender }) {
    const next = await ctx.siteSettings.updateMailSender(baseVersion, sender);
    if (next === null) throw new UseCaseError('conflict', 'site.settings.conflict');
    return { version: next, value: sender };
  },
});
