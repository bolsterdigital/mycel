// Both Playwright projects register these tasks alongside the existing administration flows.
// Each task runs in one language per project (flowLanguage).
import { test } from '../evidence/page';
import { flowLanguage, flowLocale } from '../project';

export function formAuthoring() {
  test.describe('form admin', () => {
    test.use({ locale: flowLocale });
    test('form self-service retains native saves and whole actions', async ({ page }) => {
      const { authorForm } = await import('./authoring');
      await authorForm(page, flowLanguage());
    });
    test('previews and publishes localized help choices', async ({ page }) => {
      const { localizedHelp } = await import('./builder');
      await localizedHelp(page, flowLanguage());
    });
    test('recovers a refused field and guards unsaved navigation', async ({ page }) => {
      const { recoverField } = await import('./builder');
      await recoverField(page, flowLanguage());
    });
    test('builds a form of the kind "other" and reads the real submission', async ({ page }) => {
      // One task from an empty form to the mail it sends, over some thirty screens of the builder:
      // 24 s on CI, too close to the default limit of 30 for a runner under load.
      test.setTimeout(60_000);
      const { buildAndSubmit } = await import('./builder');
      await buildAndSubmit(page, flowLanguage());
    });
  });
}
