// Both Playwright projects register these tasks alongside the existing administration flows.
import { test } from '../evidence/page';

export function formAuthoring() {
  for (const locale of ['nl', 'en']) {
    test.describe(`form admin ${locale}`, () => {
      test.use({ locale });
      test(`form self-service retains native saves and whole actions in ${locale}`, async ({
        page,
      }) => {
        const { authorForm } = await import('./authoring');
        await authorForm(page, locale);
      });
      test('previews and publishes localized help choices', async ({ page }) => {
        const { localizedHelp } = await import('./builder');
        await localizedHelp(page, locale);
      });
      test('recovers a refused field and guards unsaved navigation', async ({ page }) => {
        const { recoverField } = await import('./builder');
        await recoverField(page, locale);
      });
      test('builds a contact form and reads the real submission', async ({ page }) => {
        const { buildAndSubmit } = await import('./builder');
        await buildAndSubmit(page, locale);
      });
    });
  }
}
