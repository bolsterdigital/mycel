// What the result mails share in words and shape: a title, one sentence that says what happened, the
// total in large type, the other figures as a list, a button to the page behind them and where to
// switch the mail off. A mail brings its sentence and its figures.
//
// Rejected: `render-email`, which lays out blocks an editor wrote and is no dependency of core.

import type { CampaignResult } from '../campaigns/result.js';
import { t } from '../i18n/index.js';
import type { MailAddress, MailMessage } from '../mailing/ports.js';
import { formatAmount } from '../money/giving-mail.js';

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The day of a report in words. Days are calendar days already in the site's zone. */
export const dayFormat = (locale: string) => {
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' });
  // Noon UTC keeps a day that day.
  const at = (day: string) => new Date(`${day}T12:00:00Z`);
  return {
    day: (day: string) => format.format(at(day)),
    range: (from: string, until: string) => format.formatRange(at(from), at(until)),
  };
};

/** A number in the unit the campaign counts: people, or money for a fundraiser. */
export const valueFormat = (locale: string, { raised }: Pick<CampaignResult, 'raised'>) => {
  const number = new Intl.NumberFormat(locale);
  return (n: number) => (raised ? formatAmount(locale, n, raised.currency) : number.format(n));
};

/** The total, and its share of the goal when there is one: the first figures of a campaign. */
export function standing(locale: string, result: CampaignResult): string[] {
  const { kind, participants, raised, goal, goalPercent } = result;
  const facts = [
    t(locale, `mail.result.total.${kind}.${participants === 1 ? 'one' : 'other'}`, {
      n: new Intl.NumberFormat(locale).format(participants),
      amount: formatAmount(locale, raised?.amount ?? 0, raised?.currency ?? 'EUR'),
    }),
  ];
  if (goal && goalPercent !== null)
    facts.push(
      t(locale, 'mail.result.goal', {
        percent: new Intl.NumberFormat(locale, { style: 'percent' }).format(goalPercent / 100),
        target: valueFormat(locale, result)(goal.target),
      })
    );
  return facts;
}

export interface ResultMailContent {
  locale: string;
  tenantName: string;
  subject: string;
  title: string;
  intro: string;
  /** One line each, the total first. */
  facts: string[];
  resultUrl: string;
  settingsUrl: string;
  from: MailAddress;
  to: string;
}

export function resultMessage(content: ResultMailContent): MailMessage {
  const { locale, title, intro, facts, resultUrl, settingsUrl } = content;
  const button = t(locale, 'mail.result.button');
  const why = t(locale, 'mail.result.why', { tenant: content.tenantName });
  const text = [
    title,
    '',
    intro,
    '',
    ...facts.map((fact) => `- ${fact}`),
    '',
    `${button}: ${resultUrl}`,
    '',
    `${why} ${settingsUrl}`,
  ].join('\n');
  const [total = '', ...rest] = facts;
  const url = escapeHtml(resultUrl);
  const settings = escapeHtml(settingsUrl);
  const html = `<!doctype html>
<html lang="${escapeHtml(locale)}">
  <head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
  <body style="font-family:system-ui,sans-serif;line-height:1.5;color:#18181b;max-width:36rem;padding:1.5rem;overflow-wrap:break-word">
    <h1 style="font-size:1.25rem;line-height:1.25">${escapeHtml(title)}</h1>
    <p>${escapeHtml(intro)}</p>
    <p style="font-size:1.5rem;line-height:1.25;font-weight:600">${escapeHtml(total)}</p>
${rest.length ? `    <ul style="padding-left:1.25rem">${rest.map((fact) => `<li>${escapeHtml(fact)}</li>`).join('')}</ul>\n` : ''}    <p><a href="${url}" style="display:inline-block;background:#18181b;color:#fff;padding:.75rem 1.25rem;border-radius:.5rem;text-decoration:none">${escapeHtml(button)}</a></p>
    <p style="font-size:.875rem;color:#52525b;overflow-wrap:anywhere">${escapeHtml(t(locale, 'mail.confirm.fallback'))}<br><a href="${url}" style="color:#52525b">${url}</a></p>
    <p style="font-size:.875rem;color:#52525b;overflow-wrap:anywhere">${escapeHtml(why)}<br><a href="${settings}" style="color:#52525b">${settings}</a></p>
  </body>
</html>`;
  return {
    from: content.from,
    to: { email: content.to },
    subject: content.subject,
    text,
    html,
    stream: 'transactional',
  };
}
