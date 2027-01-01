// A form block with a title and a text of its own, on the page an agent makes with a key.
// The task is signing up: the words stand beside the form on a wide page and above it in an
// article and on a phone; field, box and button follow each other on screen as they do with Tab;
// an empty post comes back with its errors inside the block, and a filled one is taken, also
// without JavaScript. The same is measured with a form of more fields and a button as long as a
// sentence, which takes a line of its own, and at 320 px with the text at 200%. A block without
// words keeps the markup it had.
// Called from signup.spec.ts. Rejected: a test of its own (the run budget is full) and the
// registry's example page (one short form, so nothing would wrap).
import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { systemPrincipal, useCases } from '@mycel/core';
import { callApi } from '../api';
import { expectNoAxeViolations } from '../axe';
import { tenantId, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { forwarded } from '../login';
import { isA11y } from '../project';

const both = (nl: string, en = nl) => ({ nl, en });
const TITLE = 'Blijf op de hoogte';
const LONG_BUTTON = 'Ja, ik doe mee met de werkgroep en ontvang de uitnodigingen';

async function makeForms() {
  const principal = systemPrincipal(await tenantId(), 'form-split-e2e');
  return withInvoker(async (invoker) => {
    const make = async (more: boolean) => {
      const { id } = await invoker.run(useCases.createForm, principal, { kind: 'contact' });
      const { form, version } = await invoker.run(useCases.getFormForAuthoring, principal, { id });
      const field = (name: string, label: string, rest: object) => ({
        name,
        label: both(label),
        required: false,
        ...rest,
      });
      await invoker.run(useCases.updateForm, principal, {
        baseVersion: version,
        value: {
          ...form,
          minFillSeconds: 0,
          submitLabel: both(more ? LONG_BUTTON : 'Meld je aan'),
          fields: [
            ...form.fields.filter((f) => f.name === 'email'),
            ...(more
              ? [
                  field('first', 'Voornaam', { type: 'text', layout: 'half' }),
                  field('last', 'Achternaam', { type: 'text', layout: 'half' }),
                  field('phone', 'Telefoon', { type: 'phone' }),
                  field('note', 'Waarom doe je mee?', { type: 'textarea' }),
                ]
              : []),
            field('ok', 'Ja, stuur mij nieuws per e-mail. Afmelden kan altijd.', {
              type: 'checkbox',
              required: true,
            }),
          ],
        } as never,
      });
      return id;
    };
    return { short: await make(false), long: await make(true), plain: await make(false) };
  });
}

const box = async (target: Locator) => (await target.boundingBox())!;

/** Whether the words stand beside the form, from its top or in its middle, and the button beside
 *  the box to tick. */
async function shape(block: Locator) {
  const [words, side, check, button] = await Promise.all(
    ['.form-words', '.form-side', '.check', '.signup > .button'].map((part) =>
      box(block.locator(part))
    )
  );
  return {
    beside: words!.x + words!.width <= side!.x && words!.y < side!.y + side!.height,
    fromTop: Math.abs(words!.y - side!.y) < 1,
    above: words!.y + words!.height <= side!.y,
    oneLine: check!.y < button!.y + button!.height && button!.y < check!.y + check!.height,
  };
}

export async function exerciseFormSplit(page: Page, request: APIRequestContext) {
  const forms = await makeForms();
  const form = (id: string, formId: string, props: object) => ({
    id,
    type: 'form',
    version: 1,
    props: { formId, ...props },
  });
  const words = {
    title: both(TITLE, 'Stay informed'),
    body: both('Vertel hier waarover jullie mailen, en hoe vaak.', 'What you write about.'),
  };
  const publish = async (document: object) => {
    const slug = `aanmelden-${randomUUID()}`;
    const { item, revision } = await callApi(request, 'content.item.create', {
      slug,
      document: {
        title: both('Aanmelden', 'Sign up'),
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        ...document,
      },
    });
    // The key writes and does not publish, as an agent's does not.
    const editor = systemPrincipal(await tenantId(), 'form-split-e2e');
    await withInvoker((invoker) =>
      invoker.run(useCases.publishItem, editor, {
        itemId: item.id,
        revisionId: revision.id,
        locale: 'nl',
      })
    );
    return slug;
  };
  const wide = await publish({
    type: 'page',
    presentation: { layout: 'frame' },
    blocks: [
      form('short', forms.short, { ...words, variant: 'card', width: 'wide' }),
      form('long', forms.long, { ...words, variant: 'card', width: 'wide' }),
      form('plain', forms.plain, {}),
    ],
  });
  const article = await publish({
    type: 'article',
    blocks: [form('short', forms.short, { ...words, variant: 'card' })],
  });

  const size = page.viewportSize()!;
  await page.context().setExtraHTTPHeaders(forwarded());
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/probe/${wide}`);
  const short = page.locator('#block-short');
  const long = page.locator('#block-long');
  await expect(short.getByRole('heading', { level: 2, name: TITLE })).toBeVisible();
  await expect(page.locator('#block-plain .form-split, #block-plain h2')).toHaveCount(0);
  expect(await shape(short)).toMatchObject({ beside: true, fromTop: false, oneLine: true });
  expect(await shape(long)).toMatchObject({ beside: true, fromTop: true, oneLine: false });
  for (const block of [short, long]) {
    const [field, side] = [
      await box(block.getByLabel('E-mailadres')),
      await box(block.locator('form')),
    ];
    expect(Math.abs(field.width - side.width)).toBeLessThan(1);
  }
  const halves = [await box(long.getByLabel('Voornaam')), await box(long.getByLabel('Achternaam'))];
  expect(halves[0]!.y).toBe(halves[1]!.y);

  // What Tab meets is what the eye meets: field, box, button.
  await short.getByLabel('E-mailadres').focus();
  await page.keyboard.press('Tab');
  await expect(short.getByRole('checkbox')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(short.getByRole('button', { name: 'Meld je aan' })).toBeFocused();

  const measure = async (label: string, blocks: Locator[]) => {
    await layoutGate(page, label, 'main');
    await expectNoAxeViolations(page, { label });
    for (const [i, block] of blocks.entries())
      await block.screenshot({ path: test.info().outputPath(`${label}-${i}.png`) });
  };
  if (isA11y()) await measure('form-split-1280', [short, long]);

  // An empty post, past the browser's own check: the errors stand in the form's column.
  await long.locator('form').evaluate((f: HTMLFormElement) => (f.noValidate = true));
  await long.getByRole('button', { name: LONG_BUTTON }).click();
  await expect(long.getByRole('alert')).toBeVisible();
  await expect(long.locator('.field > .error')).toHaveCount(2);
  expect(await shape(long)).toMatchObject({ beside: true, fromTop: true });
  if (isA11y()) {
    await measure('form-split-errors-1280', [long]);
    await page.setViewportSize(NARROW);
    expect(await shape(long)).toMatchObject({ beside: false, above: true, oneLine: false });
    await measure('form-split-errors-320', [short, long]);
    await setTextSize(page, '200%');
    await measure('form-split-errors-320-200', [short, long]);
    await page.setViewportSize({ width: 1280, height: 900 });
  }

  await page.goto(`/probe/articles/${article}`);
  expect(await shape(short)).toMatchObject({ beside: false, above: true, oneLine: true });
  if (isA11y()) await measure('form-split-article-1280', [short]);
  await short.getByLabel('E-mailadres').fill('otter@probe.test');
  await short.getByRole('checkbox').check();
  await short.getByRole('button', { name: 'Meld je aan' }).click();
  await expect(page).toHaveURL(/thanks/);
  await page.setViewportSize(size);
}
