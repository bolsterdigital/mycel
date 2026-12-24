// A member's own choice of result mails on one site. Operators only: a key or an agent has no
// inbox. The operator is the session's, never input, so nobody switches off another's mail.

import { z } from 'zod';
import { notFound } from '../errors.js';
import type { TransactionContext } from '../ports.js';
import { defineUseCase } from '../registry.js';
import { ResultMail, ResultMailSettings, settingsWithout } from './model.js';
import './ports.js';

const member = (ctx: TransactionContext): string => {
  if (ctx.principal.actor.kind !== 'operator') throw notFound('membership', 'this operator');
  return ctx.principal.actor.operatorId;
};

export const getResultMails = defineUseCase({
  name: 'tenant.result_mail.get',
  kind: 'query',
  description:
    'Read which mails about results you get from this site: `closing` is the final result of a campaign, the morning after it closed; `milestone` tells within the hour that a campaign reached a milestone or its goal; `month` tells on the first morning of a month what came in and went in the month before, per campaign, list and stream of money you may read.',
  requires: 'content:read',
  actors: ['operator'],
  input: z.object({}).strict(),
  output: ResultMailSettings,
  examples: [{ input: {} }],
  async handler(ctx) {
    const off = await ctx.resultMails.off(member(ctx));
    if (!off) throw notFound('membership', 'this operator');
    return settingsWithout(off);
  },
});

export const updateResultMails = defineUseCase({
  name: 'tenant.result_mail.update',
  kind: 'command',
  description:
    'Choose which mails about results you get from this site; it changes nothing for other members.',
  requires: 'content:read',
  actors: ['operator'],
  input: ResultMailSettings,
  output: ResultMailSettings,
  examples: [{ input: { closing: false, milestone: true, month: true } }],
  async handler(ctx, settings) {
    const off = ResultMail.options.filter((mail) => !settings[mail]);
    if (!(await ctx.resultMails.setOff(member(ctx), off)))
      throw notFound('membership', 'this operator');
    return settings;
  },
});
