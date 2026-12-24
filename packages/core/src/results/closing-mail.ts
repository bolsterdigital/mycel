// What the closing report says: the total and its share of the goal, and with the right to its
// source the period and the best day, week or month. Every figure comes from the report; this file
// only words them. The wording follows the result screen, so the mail and the page behind its
// button read as one. The mail names the day of its figures: a refund or an erasure afterwards
// changes the page and not a mail that was sent.
//
// Rejected: the course as a picture for now (mail shows no SVG, and a picture address that needs
// no login would show what `supporters:read` guards), and a table of all steps
// (the page has it).

import { t, type MessageKey } from '../i18n/index.js';
import { pickAny } from '../i18n/locale.js';
import type { MailAddress, MailMessage } from '../mailing/ports.js';
import { formatAmount } from '../money/giving-mail.js';
import type { ClosingReport } from './closing.js';

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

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
  const { kind, participants, raised, goal, goalPercent, course } = result;
  const number = new Intl.NumberFormat(locale);
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' });
  // Days are calendar days already in the site's zone; noon UTC keeps them that day.
  const at = (day: string) => new Date(`${day}T12:00:00Z`);
  const money = (minor: number) => formatAmount(locale, minor, raised?.currency ?? 'EUR');
  const value = (n: number) => (raised ? money(n) : number.format(n));
  const facts = [
    t(locale, `mail.closing.total.${kind}.${participants === 1 ? 'one' : 'other'}`, {
      n: number.format(participants),
      amount: money(raised?.amount ?? 0),
    }),
  ];
  if (goal && goalPercent !== null)
    facts.push(
      t(locale, 'mail.closing.goal', {
        percent: new Intl.NumberFormat(locale, { style: 'percent' }).format(goalPercent / 100),
        target: value(goal.target),
      })
    );
  if (!course) return facts;
  if (course.money?.returned)
    facts.push(t(locale, 'mail.closing.returned', { amount: money(course.money.returned) }));
  facts.push(
    t(locale, 'mail.closing.period', {
      from: dates.format(at(course.from)),
      until: dates.format(at(course.until)),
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
        when: dates.formatRange(at(best.from), at(best.until)),
      })
    );
  return facts;
}

export function renderClosingMail(input: ClosingMailInput): MailMessage {
  const { report, locale, resultUrl, settingsUrl } = input;
  const params = {
    tenant: input.tenantName,
    title: pickAny(report.title, locale, input.defaultLocale) || t(locale, 'mail.closing.untitled'),
    day: new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
      new Date(`${report.day}T12:00:00Z`)
    ),
  };
  const m = (key: MessageKey) => t(locale, key, params);
  const intro = m(`mail.closing.intro.${report.result.kind}`);
  const facts = factsOf(input);
  const text = [
    params.title,
    '',
    intro,
    '',
    ...facts.map((fact) => `- ${fact}`),
    '',
    `${m('mail.closing.button')}: ${resultUrl}`,
    '',
    `${m('mail.closing.why')} ${settingsUrl}`,
  ].join('\n');
  const [total = '', ...rest] = facts;
  const url = escapeHtml(resultUrl);
  const settings = escapeHtml(settingsUrl);
  const html = `<!doctype html>
<html lang="${escapeHtml(locale)}">
  <head><meta charset="utf-8"><title>${escapeHtml(params.title)}</title></head>
  <body style="font-family:system-ui,sans-serif;line-height:1.5;color:#18181b;max-width:36rem;padding:1.5rem;overflow-wrap:break-word">
    <h1 style="font-size:1.25rem;line-height:1.25">${escapeHtml(params.title)}</h1>
    <p>${escapeHtml(intro)}</p>
    <p style="font-size:1.5rem;line-height:1.25;font-weight:600">${escapeHtml(total)}</p>
${rest.length ? `    <ul style="padding-left:1.25rem">${rest.map((fact) => `<li>${escapeHtml(fact)}</li>`).join('')}</ul>\n` : ''}    <p><a href="${url}" style="display:inline-block;background:#18181b;color:#fff;padding:.75rem 1.25rem;border-radius:.5rem;text-decoration:none">${escapeHtml(m('mail.closing.button'))}</a></p>
    <p style="font-size:.875rem;color:#52525b;overflow-wrap:anywhere">${escapeHtml(m('mail.confirm.fallback'))}<br><a href="${url}" style="color:#52525b">${url}</a></p>
    <p style="font-size:.875rem;color:#52525b;overflow-wrap:anywhere">${escapeHtml(m('mail.closing.why'))}<br><a href="${settings}" style="color:#52525b">${settings}</a></p>
  </body>
</html>`;
  return {
    from: input.from,
    to: { email: input.to },
    subject: m('mail.closing.subject'),
    text,
    html,
    stream: 'transactional',
  };
}
