// The bookkeeper gets the same payment selection as the admin list, one row per payment.
// Use the audited registry command and a bounded projection instead of handing out full
// supporter or payment records. Erasure keeps the payment and clears its address.

import { z } from 'zod';
import { defineUseCase } from '../../registry.js';
import { isTombstone } from '../../supporters/erasure.js';
import { csvFile } from '../../util/csv.js';
import { PAYMENT_FILTER_FIELDS } from '../model.js';
import {
  attentionFilter,
  SubscriptionAttention,
  SubscriptionKind,
  SubscriptionStatus,
} from '../subscription-model.js';
import '../ports.js';

const COLUMNS = [
  'created_at',
  'amount_minor',
  'currency',
  'status',
  'kind',
  'campaign_id',
  'payment_id',
  'subscription_id',
  'provider_reference',
  'email',
] as const;

const MAX_ROWS = 50_000;

export const exportDonations = defineUseCase({
  name: 'donation.export',
  kind: 'command',
  effect: 'export',
  requires: 'supporters:export',
  alsoRequires: ['donations:read'],
  description:
    'Export up to 50,000 payments as CSV, newest first. Filter by creation time (from inclusive, until exclusive), payment status and giving kind. Pass subscription filters to export payments of matching subscriptions only. Erased givers have no email. Truncated means more payments matched.',
  input: z
    .object({
      ...PAYMENT_FILTER_FIELDS,
      subscriptions: z
        .object({
          status: SubscriptionStatus.optional(),
          kind: SubscriptionKind.optional(),
          attention: SubscriptionAttention.optional(),
        })
        .strict()
        .optional(),
    })
    .strict(),
  output: z.object({
    csv: z.string(),
    rows: z.number().int().nonnegative(),
    truncated: z.boolean(),
  }),
  examples: [{ input: {} }, { input: { status: 'paid', subscriptions: { kind: 'donation' } } }],
  async handler(ctx, { subscriptions, ...filter }) {
    const found = await ctx.payments.exportRows(
      {
        ...filter,
        subscriptions: subscriptions && {
          status: subscriptions.status,
          kind: subscriptions.kind,
          ...attentionFilter(subscriptions.attention, ctx.clock.now()),
        },
      },
      MAX_ROWS + 1
    );
    const rows = found.slice(0, MAX_ROWS);
    return {
      csv: csvFile(
        COLUMNS,
        rows.map(({ payment, interval, email }) => [
          payment.createdAt,
          payment.amount,
          payment.currency,
          payment.status,
          payment.kind === 'membership'
            ? 'membership'
            : interval === 'month'
              ? 'monthly'
              : interval === 'year'
                ? 'yearly'
                : 'oneoff',
          payment.campaignId,
          payment.id,
          payment.subscriptionId,
          payment.providerRef,
          email && !isTombstone(email) ? email : null,
        ])
      ),
      rows: rows.length,
      truncated: found.length > MAX_ROWS,
    };
  },
});
