// The choice of a language above the texts of a field or a notification (TextLanguage.svelte).
import type { Locator } from '@playwright/test';

/** Show the texts of one language in the panel; those of the others stay in the form, unseen. */
export const readIn = (panel: Locator, lang: string) =>
  panel.locator(`.text-language label:has([value="${lang}"])`).click();

/** Write the same text in both languages of the site, the default one last, so it is the one shown. */
export async function writeBoth(panel: Locator, name: string, nl: string, en: string) {
  for (const [lang, text] of [
    ['en', en],
    ['nl', nl],
  ] as const) {
    await readIn(panel, lang);
    await panel.locator(`[name="${name}.${lang}"]`).fill(text);
  }
}
