// What the result mails share in words and shape: a title, one sentence that says what happened, the
// total in large type, the other figures as a list, the course as bars, a button to the page behind them and where to
// switch the mail off. A mail brings its sentence and its figures; one about more than one campaign
// brings them under headings.
//
// Rejected: `render-email`, which lays out blocks an editor wrote and is no dependency of core.

import { dateLocale } from '../i18n/locale.js';
import type { CampaignKind } from '../campaigns/model.js';
import type { CampaignResult } from '../campaigns/result.js';
import { t } from '../i18n/index.js';
import type { MailAddress, MailMessage } from '../mailing/ports.js';
import { formatAmount } from '../money/giving-mail.js';

export const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The day of a report in words. Days are calendar days already in the site's zone. */
export const dayFormat = (locale: string) => {
  const format = new Intl.DateTimeFormat(dateLocale(locale), {
    dateStyle: 'long',
    timeZone: 'UTC',
  });
  const month = new Intl.DateTimeFormat(dateLocale(locale), {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  // Noon UTC keeps a day that day.
  const at = (day: string) => new Date(`${day}T12:00:00Z`);
  return {
    day: (day: string) => format.format(at(day)),
    /** `YYYY-MM` as `December 2026`. */
    month: (yearMonth: string) => month.format(at(`${yearMonth}-01`)),
    range: (from: string, until: string) => format.formatRange(at(from), at(until)),
  };
};

/** A number in the unit the campaign counts: people, or money for a fundraiser. */
export const valueFormat = (locale: string, { raised }: Pick<CampaignResult, 'raised'>) => {
  const number = new Intl.NumberFormat(locale);
  return (n: number) => (raised ? formatAmount(locale, n, raised.currency) : number.format(n));
};

/** People, or money with its gifts, in the words of the campaign's kind. */
export const countFact = (
  locale: string,
  kind: CampaignKind,
  participants: number,
  money: { amount: number; currency: string } | null
): string =>
  t(locale, `mail.result.total.${kind}.${participants === 1 ? 'one' : 'other'}`, {
    n: new Intl.NumberFormat(locale).format(participants),
    amount: formatAmount(locale, money?.amount ?? 0, money?.currency ?? 'EUR'),
  });

/** The total, and its share of the goal when there is one: the first figures of a campaign. */
export function standing(locale: string, result: CampaignResult): string[] {
  const { kind, participants, raised, goal, goalPercent } = result;
  const facts = [countFact(locale, kind, participants, raised)];
  if (goal && goalPercent !== null)
    facts.push(
      t(locale, 'mail.result.goal', {
        percent: new Intl.NumberFormat(locale, { style: 'percent' }).format(goalPercent / 100),
        target: valueFormat(locale, result)(goal.target),
      })
    );
  return facts;
}

/** Figures under a heading of their own. */
export interface ResultMailSection {
  title: string;
  facts: string[];
  /** The courses behind the figures (`courseBars`), under them; HTML part only. */
  bars?: string;
}

export interface ResultMailContent {
  locale: string;
  tenantName: string;
  subject: string;
  title: string;
  intro: string;
  /** One line each, the total first; empty when the figures are in sections. */
  facts: string[];
  /** The course behind the figures (`courseBars`), under them; HTML part only. */
  bars?: string;
  sections?: ResultMailSection[];
  /** The words on the button; `View the result` unless the page behind it is another. */
  button?: string;
  resultUrl: string;
  settingsUrl: string;
  from: MailAddress;
  to: string;
}

export function resultMessage(content: ResultMailContent): MailMessage {
  const { locale, title, intro, facts, sections = [], resultUrl, settingsUrl } = content;
  const button = content.button ?? t(locale, 'mail.result.button');
  const why = t(locale, 'mail.result.why', { tenant: content.tenantName });
  const text = [
    title,
    '',
    intro,
    '',
    ...facts.map((fact) => `- ${fact}`),
    ...(facts.length ? [''] : []),
    ...sections.flatMap((s) => [s.title, ...s.facts.map((fact) => `- ${fact}`), '']),
    `${button}: ${resultUrl}`,
    '',
    `${why} ${settingsUrl}`,
  ].join('\n');
  const [total, ...rest] = facts;
  const list = (items: string[]) =>
    `<ul style="padding-left:1.25rem">${items.map((fact) => `<li>${escapeHtml(fact)}</li>`).join('')}</ul>`;
  const figures = [
    ...(total === undefined
      ? []
      : [`<p style="font-size:1.5rem;line-height:1.25;font-weight:600">${escapeHtml(total)}</p>`]),
    ...(rest.length ? [list(rest)] : []),
    ...(content.bars ? [content.bars] : []),
    ...sections.map(
      (s) =>
        `<h2 style="font-size:1rem;line-height:1.25">${escapeHtml(s.title)}</h2>${list(s.facts)}${s.bars ?? ''}`
    ),
  ];
  const url = escapeHtml(resultUrl);
  const settings = escapeHtml(settingsUrl);
  const html = `<!doctype html>
<html lang="${escapeHtml(locale)}">
  <head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
  <body style="font-family:system-ui,sans-serif;line-height:1.5;color:#18181b;max-width:36rem;padding:1.5rem;overflow-wrap:break-word">
    <h1 style="font-size:1.25rem;line-height:1.25">${escapeHtml(title)}</h1>
    <p>${escapeHtml(intro)}</p>
${figures.map((figure) => `    ${figure}\n`).join('')}    <p><a href="${url}" style="display:inline-block;background:#18181b;color:#fff;padding:.75rem 1.25rem;border-radius:.5rem;text-decoration:none">${escapeHtml(button)}</a></p>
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
