// What the month report says: under a heading per source, what each campaign counted, who joined and
// left each list, and what money came in and went back. It words figures and counts nothing; a
// figure the reader may not see is not in the report any more (`monthFor`).
//
// Rejected: a table of the figures (a phone gives it no room, and three numbers fit a sentence), and one large
// figure on top as in the other result mails (people and money have no sum).

import { t } from '../i18n/index.js';
import { pickAny } from '../i18n/locale.js';
import type { MailAddress, MailMessage } from '../mailing/ports.js';
import { formatAmount } from '../money/giving-mail.js';
import { courseBars } from './course-bars.js';
import {
  countFact,
  dayFormat,
  resultMessage,
  valueFormat,
  type ResultMailSection,
} from './layout.js';
import type { MonthReport } from './month.js';

/** Bars for this many campaigns, the largest first: Gmail cuts a mail off at 102 kB. */
const BARS_UP_TO = 5;

export interface MonthMailInput {
  /** Only what this recipient may read. */
  report: MonthReport;
  locale: string;
  defaultLocale: string;
  tenantName: string;
  resultUrl: string;
  settingsUrl: string;
  from: MailAddress;
  to: string;
}

/** What came in, when something did, and what went back: apart when that is all that happened. */
function moneyFacts(
  locale: string,
  { gifts, returned, currency }: { gifts: number; returned: number; currency: string },
  received: string
): string[] {
  const amount = formatAmount(locale, returned, currency);
  if (!gifts) return [t(locale, 'mail.month.returned', { amount })];
  return returned ? [received, t(locale, 'mail.closing.returned', { amount })] : [received];
}

function campaignFacts({ report, locale, defaultLocale }: MonthMailInput): string[] {
  return report.campaigns.flatMap(({ title, result }) => {
    const { course, raised, participants } = result;
    if (!course) return [];
    const { money } = course;
    const counted = t(locale, 'mail.month.campaign', {
      counted: countFact(
        locale,
        result.kind,
        course.participants,
        money && { ...money, amount: money.net }
      ),
      total: valueFormat(locale, result)(raised?.amount ?? participants),
    });
    const facts = money
      ? moneyFacts(locale, { ...money, gifts: course.participants }, counted)
      : [counted];
    const name = nameOf(title, locale, defaultLocale);
    return facts.map((fact) => `${name}: ${fact}`);
  });
}

const nameOf = (title: Record<string, string>, locale: string, defaultLocale: string): string =>
  pickAny(title, locale, defaultLocale) || t(locale, 'mail.result.untitled');

/** The month of each campaign as bars, under its name. */
const campaignBars = ({ report, locale, defaultLocale }: MonthMailInput): string =>
  report.campaigns
    .map(({ title, result }) => courseBars(locale, result, nameOf(title, locale, defaultLocale)))
    .filter(Boolean)
    .slice(0, BARS_UP_TO)
    .join('');

function streamFacts({ report: { money, campaigns }, locale }: MonthMailInput): string[] {
  const number = new Intl.NumberFormat(locale);
  const facts = money.received.flatMap((row) =>
    moneyFacts(
      locale,
      row,
      t(locale, `mail.month.received.${row.gifts === 1 ? 'one' : 'other'}`, {
        amount: formatAmount(locale, row.net, row.currency),
        n: number.format(row.gifts),
      })
    )
  );
  // The same gift is under its campaign and here, and nobody should add the two.
  if (campaigns.some(({ result }) => result.kind === 'fundraiser'))
    facts.push(t(locale, 'mail.month.withCampaigns'));
  for (const kind of ['donations', 'memberships'] as const) {
    const { started, stopped, running } = money[kind];
    if (started || stopped)
      facts.push(
        t(locale, `mail.month.${kind}`, {
          started: number.format(started),
          stopped: number.format(stopped),
          running: number.format(running),
        })
      );
  }
  return facts;
}

export function renderMonthMail(input: MonthMailInput): MailMessage {
  const { report, locale, tenantName: tenant } = input;
  const dates = dayFormat(locale);
  const number = new Intl.NumberFormat(locale);
  const month = dates.month(report.month);
  const sections: ResultMailSection[] = [
    {
      title: t(locale, 'mail.month.campaigns'),
      facts: campaignFacts(input),
      bars: campaignBars(input),
    },
    {
      title: t(locale, 'mail.month.lists'),
      facts: report.lists.map(({ list, joined, left, members }) =>
        t(locale, 'mail.month.list', {
          list,
          joined: number.format(joined),
          left: number.format(left),
          members: number.format(members),
        })
      ),
    },
    { title: t(locale, 'mail.month.money'), facts: streamFacts(input) },
  ];
  return resultMessage({
    ...input,
    title: t(locale, 'mail.month.title', { month }),
    subject: t(locale, 'mail.month.subject', { month, tenant }),
    intro: t(locale, 'mail.month.intro', { month, tenant, day: dates.day(report.day) }),
    facts: [],
    sections: sections.filter(({ facts }) => facts.length),
    button: t(locale, 'mail.month.button'),
  });
}
