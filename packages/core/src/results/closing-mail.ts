// What the closing report says: the total and its share of the goal, and with the right to its
// source the period and the best day, week or month. Every figure comes from the report; this file
// only words them. The wording follows the result screen, so the mail and the page behind its
// button read as one. The mail names the day of its figures: a refund or an erasure afterwards
// changes the page and not a mail that was sent.
//
// Rejected: the course as a picture for now (mail shows no SVG, and a picture address that needs
// no login would show what `supporters:read` guards), and a table of all steps
// (the page has it).

import { t } from '../i18n/index.js';
import { pickAny } from '../i18n/locale.js';
import type { MailAddress, MailMessage } from '../mailing/ports.js';
import type { ClosingReport } from './closing.js';
import { dayFormat, resultMessage, standing, valueFormat } from './layout.js';

export interface ClosingMailInput {
  /** `result.course` is null for a recipient without the right to its source. */
  report: ClosingReport;
  locale: string;
  defaultLocale: string;
  tenantName: string;
  resultUrl: string;
  settingsUrl: string;
  from: MailAddress;
  to: string;
}

/** The facts of the report, one line each, the total first. */
function factsOf({ report: { result }, locale }: ClosingMailInput): string[] {
  const { course } = result;
  const dates = dayFormat(locale);
  const value = valueFormat(locale, result);
  const facts = standing(locale, result);
  if (!course) return facts;
  if (course.money?.returned)
    facts.push(t(locale, 'mail.closing.returned', { amount: value(course.money.returned) }));
  facts.push(
    course.from === course.until
      ? t(locale, 'mail.closing.period.day', { day: dates.day(course.from) })
      : t(locale, 'mail.closing.period', {
          from: dates.day(course.from),
          until: dates.day(course.until),
        })
  );
  const counted = (step: (typeof course.steps)[number]) => step.money?.net ?? step.participants;
  const best = course.steps.reduce<(typeof course.steps)[number] | null>(
    (top, step) => (counted(step) > (top ? counted(top) : 0) ? step : top),
    null
  );
  if (best && course.steps.length > 1)
    facts.push(
      t(locale, `mail.closing.best.${course.step}`, {
        n: value(counted(best)),
        when: dates.range(best.from, best.until),
      })
    );
  return facts;
}

export function renderClosingMail(input: ClosingMailInput): MailMessage {
  const { report, locale } = input;
  const title =
    pickAny(report.title, locale, input.defaultLocale) || t(locale, 'mail.result.untitled');
  return resultMessage({
    ...input,
    title,
    subject: t(locale, 'mail.closing.subject', { title }),
    intro: t(locale, `mail.closing.intro.${report.result.kind}`, {
      tenant: input.tenantName,
      day: dayFormat(locale).day(report.day),
    }),
    facts: factsOf(input),
  });
}
