// One outline deep (docs/architecture/admin-patterns.md, Character and Form section): a group of
// fields draws no outline, and the card of a table, a list of facts or a list of rows falls away
// inside anything that has an outline already. A fold never stands in a fold (Fold), closed or
// open: nobody finds what is behind two of them. It measures the painted borders, because the
// class names were right while an older rule for every `fieldset` drew the outline anyway.
// Rejected: a list of allowed parents per component, which is the stylesheet written twice.
import type { Page } from '@playwright/test';

/** What breaks the rule on the open page, by name. */
export const outlineProblems = (page: Page) =>
  page.evaluate(() => {
    const sides = ['Top', 'Right', 'Bottom', 'Left'] as const;
    const lined = (el: Element) => {
      const style = getComputedStyle(el);
      return sides.every((s) => parseFloat(style[`border${s}Width`]) > 0);
    };
    const name = (el: Element) =>
      `${el.className} "${el.querySelector('legend, caption, dt, li')?.textContent?.trim().slice(0, 40)}"`;
    const out: string[] = [];
    for (const fold of document.querySelectorAll('main .ui-fold.surface .ui-fold.surface'))
      out.push(`fold in a fold: ${fold.querySelector('summary')?.textContent?.trim()}`);
    for (const group of document.querySelectorAll('main .ui-fieldset'))
      if (lined(group)) out.push(`outlined group: ${name(group)}`);
    for (const card of document.querySelectorAll(
      'main :is(.ui-table-scroll, .ui-meta, .ui-rows, .ui-form-card)'
    )) {
      if (!lined(card)) continue;
      const main = card.closest('main');
      for (let up = card.parentElement; up && up !== main; up = up.parentElement)
        if (lined(up)) out.push(`card in an outline (${up.className}): ${name(card)}`);
    }
    return out;
  });
