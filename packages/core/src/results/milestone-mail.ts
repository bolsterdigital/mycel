// What a milestone mail says: which step was reached, where the campaign stands and what comes
// next. The step is in the subject, so two milestones of one campaign are two subjects, in an
// inbox and in what a provider lists (`send-attempts.ts` matches on recipient and subject).
//
// Rejected: how fast it went (the course needs `supporters:read`, and the page has it).

import { t } from '../i18n/index.js';
import { pickAny } from '../i18n/locale.js';
import type { MailAddress, MailMessage } from '../mailing/ports.js';
import { dayFormat, resultMessage, standing, valueFormat } from './layout.js';
import type { MilestoneReport } from './milestone.js';

export interface MilestoneMailInput {
  report: MilestoneReport;
  locale: string;
  defaultLocale: string;
  tenantName: string;
  resultUrl: string;
  settingsUrl: string;
  from: MailAddress;
  to: string;
}

export function renderMilestoneMail(input: MilestoneMailInput): MailMessage {
  const { report, locale } = input;
  const { result, step, next } = report;
  const value = valueFormat(locale, result);
  const title =
    pickAny(report.title, locale, input.defaultLocale) || t(locale, 'mail.result.untitled');
  const which = step === result.goal?.target ? 'goal' : 'step';
  const facts = standing(locale, result);
  if (next !== null)
    facts.push(
      next === result.goal?.target
        ? t(locale, 'mail.milestone.next.goal')
        : t(locale, 'mail.milestone.next.step', { step: value(next) })
    );
  return resultMessage({
    ...input,
    title,
    subject: t(locale, `mail.milestone.subject.${which}`, { step: value(step), title }),
    intro: t(locale, `mail.milestone.intro.${which}`, {
      step: value(step),
      tenant: input.tenantName,
      day: dayFormat(locale).day(report.day),
    }),
    facts,
  });
}
