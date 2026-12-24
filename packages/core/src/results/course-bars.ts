// A campaign's course as bars inside a result mail: the shape of the result screen
// (`CampaignCourse.svelte`), one bar per step with a line at zero, made of table cells. So the
// picture shows with images switched off, and it is in the mail of exactly those who may read the
// course: there is no address that would open it to anybody else.
//
// The height is an attribute of a nested cell and the width a share of the row, because Outlook
// ignores both on a `div`. The bars are hidden from assistive technology: the sentence above them
// and the facts in the mail say what they show, and the text part of the mail has those facts.
//
// Rejected: a PNG as in a newsletter (`mailing/images.ts`: its address asks for no login, so it
// would need a signature, an end date and a sweep, and Outlook shows no image until asked), and the
// line of `@mycel/chart` (its dates overlap at a day per point, its axis halves a signature, and a
// day with more returned than given falls below the drawing).

import type { CampaignCourse, CampaignResult } from '../campaigns/result.js';
import { t } from '../i18n/index.js';
import { dayFormat, escapeHtml, valueFormat } from './layout.js';

type Step = CampaignCourse['steps'][number];

/** What a step counts: people, or for a fundraiser its money after refunds. */
export const counted = (step: Step): number => step.money?.net ?? step.participants;

/** The step that counted most, the first of equals; null when none counted anything. */
export const bestStep = ({ steps }: CampaignCourse): Step | null =>
  steps.reduce<Step | null>(
    (top, step) => (counted(step) > (top ? counted(top) : 0) ? step : top),
    null
  );

/** Pixels from the highest to the lowest bar. */
const HEIGHT = 96;
const BAR = '#52525b';
const TABLE =
  'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%';

const bar = (height: number) =>
  `<table ${TABLE}"><tr><td height="${height}" bgcolor="${BAR}" style="height:${height}px;font-size:0;line-height:0">&nbsp;</td></tr></table>`;

/**
 * The bars as HTML, under `title` when a mail has more than one campaign. Empty when there is no
 * course to see: withheld from this reader, or fewer than two steps that counted something.
 */
export function courseBars(
  locale: string,
  result: Pick<CampaignResult, 'raised' | 'course'>,
  title?: string
): string {
  const { course } = result;
  const best = course && bestStep(course);
  if (!best || course.steps.filter(counted).length < 2) return '';
  const values = course.steps.map(counted);
  const bottom = Math.min(0, ...values);
  const scale = HEIGHT / (counted(best) - bottom);
  // As on the screen: whatever counted something is visible.
  const height = (n: number) => Math.max(2, Math.round(Math.abs(n) * scale));
  const width = `${(100 / values.length).toFixed(2)}%`;
  const row = (cell: string, shown: (n: number) => boolean) =>
    `<tr>${values.map((n) => `<td width="${width}" ${cell}>${shown(n) ? bar(height(n)) : ''}</td>`).join('')}</tr>`;
  const rows = [
    row('valign="bottom" style="padding:0 1px 0 0;border-bottom:1px solid #71717a"', (n) => n > 0),
    ...(bottom < 0 ? [row('valign="top" style="padding:0 1px 0 0"', (n) => n < 0)] : []),
  ];
  const dates = dayFormat(locale);
  const small = 'font-size:.875rem;color:#52525b';
  const caption = t(locale, `mail.result.bars.${course.step}`, {
    n: valueFormat(locale, result)(counted(best)),
  });
  return [
    '<div style="margin:1rem 0">',
    title === undefined ? '' : `<p style="margin:0;font-weight:600">${escapeHtml(title)}</p>`,
    `<p style="margin:0 0 .5rem;${small}">${escapeHtml(caption)}</p>`,
    `<table aria-hidden="true" ${TABLE};table-layout:fixed">${rows.join('')}</table>`,
    `<table ${TABLE};${small}"><tr><td align="left">${escapeHtml(dates.day(course.from))}</td>`,
    `<td align="right">${escapeHtml(dates.day(course.until))}</td></tr></table>`,
    '</div>',
  ].join('');
}
