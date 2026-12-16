// MY-341: where a form's labels stand. A form block has them above its fields everywhere, in the
// card variant and in the body of a campaign page too; only a campaign's own action area carries a
// short label inside a text field, once the script measured that it fits. One site holds both: a
// petition whose landing page also places an ordinary form with a long question, and a page with
// that form, the petition's full card and its teaser. Measured per field at desktop, a tablet, a
// phone, 320 CSS px and 200% text, in nl and in the longer en: empty, focused, filled, autofilled
// and filled in again by the server after a refusal, label and typed text never share a pixel, and
// the label's box stays on its field, also where the column is wider than the field. Without
// JavaScript every label stands above its field and the form posts.
// Rejected: a screenshot comparison, which says nothing about the state a visitor types in.

import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  BLOCK_DEFINITIONS as DEFS,
  systemPrincipal,
  useCases,
  type ContentDocumentInput,
} from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { expectNoAxeViolations } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';

const QUESTION = {
  nl: 'Waarom vind jij dat de gemeente nu iets aan de luchtkwaliteit in de wijk moet doen?',
  en: 'Why do you think the municipality should act on the air quality in the neighbourhood now, and not next year?',
};
const LONG_WORD = 'Luchtkwaliteitsverbeteringsmaatregelenpakketbeoordelingscommissie';

const SHORT = ['email', 'city', 'phone', 'note'];
const LONG = ['why', 'term'];

const both = (nl: string, en = nl) => ({ nl, en });
const fields = [
  { name: 'city', type: 'text' as const, label: both('Plaats', 'City'), required: true },
  { name: 'why', type: 'text' as const, label: QUESTION, required: false },
  { name: 'term', type: 'text' as const, label: both(LONG_WORD), required: false },
  { name: 'phone', type: 'phone' as const, label: both('Telefoon', 'Phone'), required: false },
  {
    name: 'note',
    type: 'textarea' as const,
    label: both('Bericht', 'Message'),
    help: both('Dit lezen we voor in de raad.', 'We read this out in the council.'),
    required: false,
  },
  {
    name: 'area',
    type: 'choice' as const,
    label: both('Wijk', 'Area'),
    required: false,
    options: [{ value: 'north', label: both('Noord', 'North') }],
  },
];

async function fixture(site: string, email: string) {
  const { id } = await asOwner((owner) =>
    testTenant(owner, site, {
      locales: ['nl', 'en'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
    })
  );
  const principal = systemPrincipal(id, 'compact-labels-e2e');
  const landing = await withInvoker(async (invoker) => {
    await invoker.run(useCases.inviteMember, principal, { email, capabilities: ['tenant:admin'] });
    const fill = async (formId: string) => {
      const { form, version } = await invoker.run(useCases.getFormForAuthoring, principal, {
        id: formId,
      });
      await invoker.run(useCases.updateForm, principal, {
        baseVersion: version,
        value: {
          ...form,
          minFillSeconds: 0,
          fields: [
            ...form.fields.filter((f) => f.name === 'email' || f.type === 'consent'),
            ...fields,
          ],
        },
      });
    };
    const publish = async (itemId: string, revisionId: string) => {
      for (const locale of ['nl', 'en'])
        await invoker.run(useCases.publishItem, principal, { itemId, revisionId, locale });
    };
    const contact = await invoker.run(useCases.createForm, principal, {
      kind: 'contact',
      name: both('Contact'),
    });
    await fill(contact.id);
    const block: ContentDocumentInput['blocks'][number] = {
      type: 'form',
      version: DEFS.form.version,
      props: { formId: contact.id, variant: 'card', width: 'content' },
    };
    const campaign = await invoker.run(useCases.composeCampaign, principal, {
      kind: 'petition',
      title: both('Schone lucht', 'Clean air'),
      defaultLocale: 'nl',
      locales: ['nl', 'en'],
      slug: 'petitie',
      goal: { target: 500, milestones: [] },
    });
    await fill(campaign.formId!);
    const { item, revision } = await invoker.run(useCases.getItem, principal, {
      itemId: campaign.landingItemId,
    });
    const saved = await invoker.run(useCases.updateItem, principal, {
      itemId: item.id,
      baseRevisionId: revision.id,
      document: { ...revision.document, blocks: [block] },
    });
    await publish(item.id, saved.revision.id);
    const { updatedAt } = await invoker.run(useCases.getCampaign, principal, {
      campaignId: campaign.id,
    });
    await invoker.run(useCases.openCampaign, principal, {
      campaignId: campaign.id,
      baseUpdatedAt: updatedAt,
    });
    const card = (variant: 'full' | 'compact', width: 'content' | 'wide') => ({
      type: 'campaign-card' as const,
      version: DEFS['campaign-card'].version,
      props: { campaignId: campaign.id, variant, width },
    });
    const host = await invoker.run(useCases.createItem, principal, {
      slug: 'gewoon',
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: both('Doe mee', 'Join in'),
        blocks: [
          { ...block, props: { ...block.props, variant: 'default' } } as typeof block,
          card('full', 'wide'),
          card('compact', 'content'),
        ],
      },
    });
    await publish(host.item.id, host.revision.id);
    return { itemId: item.id, campaignId: campaign.id };
  });
  const close = () =>
    withInvoker(async (invoker) => {
      const { campaignId } = landing;
      const { updatedAt } = await invoker.run(useCases.getCampaign, principal, { campaignId });
      await invoker.run(useCases.closeCampaign, principal, {
        campaignId,
        baseUpdatedAt: updatedAt,
      });
    });
  return { itemId: landing.itemId, close };
}

interface Placed {
  name: string;
  inside: boolean;
  /** The label's text boxes end above the line the visitor types on. */
  clear: boolean;
  /** The whole label lies within its field, sideways. */
  whole: boolean;
  /** The label's own box, which is painted once it is small, stays on its control. */
  within: boolean;
  lines: number;
}

/** Where each label of a text field stands against the text of its control. */
const placed = (form: Locator): Promise<Placed[]> =>
  form.locator('.field:has(> input:not([type="checkbox"]), > textarea)').evaluateAll((all) =>
    all.map((field) => {
      const label = field.querySelector('label')!;
      const control = field.querySelector<HTMLInputElement>('input, textarea')!;
      const range = document.createRange();
      range.selectNodeContents(label);
      const text = [...range.getClientRects()];
      const box = control.getBoundingClientRect();
      const style = getComputedStyle(control);
      const typed = box.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop);
      const bottom = Math.max(...text.map((r) => r.bottom));
      const column = field.getBoundingClientRect();
      const strip = label.getBoundingClientRect();
      const inside = bottom > box.top + 1;
      return {
        name: control.name,
        inside,
        clear: bottom <= typed + 1,
        whole: text.every((r) => r.left >= column.left - 1 && r.right <= column.right + 1),
        within:
          !inside ||
          (strip.left >= box.left &&
            strip.right <= box.right &&
            strip.top >= box.top &&
            strip.bottom <= box.bottom),
        lines: new Set(text.map((r) => Math.round(r.top))).size,
      };
    })
  );

const PLACED = { clear: true, whole: true, within: true };
const TYPED: Record<string, string> = { email: 'lezer@probe.test', phone: '06 12345678' };

const names = (all: Placed[], inside: boolean) =>
  all
    .filter((p) => p.inside === inside)
    .map((p) => p.name)
    .sort();

const settled = (page: Page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  );

/** Each short field in turn in the state the browser's own autofill gives it, which no script can. */
async function autofilled(page: Page, form: Locator, check: (name: string) => Promise<void>) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument');
  for (const name of SHORT) {
    const { nodeId } = await cdp.send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: `.campaign-action form.signup [name="${name}"]`,
    });
    await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['autofill'] });
    const forced = await form.locator(`[name="${name}"]`).evaluate((c) => c.matches(':autofill'));
    expect(forced, `${name}: autofill is forced`).toBe(true);
    await check(name);
    await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
  }
  await cdp.detach();
}

/** An ordinary form: every label above its field and whole, whatever the width. */
async function expectAbove(form: Locator, at: string) {
  const all = await placed(form);
  expect(names(all, false), `${at}: above`).toEqual([...SHORT, ...LONG].sort());
  for (const p of all) expect(p, `${at}: ${p.name}`).toMatchObject({ clear: true, whole: true });
}

/** The action area: short labels inside, long ones above; nothing overlaps, focused or filled. */
async function expectCompact(page: Page, form: Locator, at: string, exact: boolean) {
  const rest = await placed(form);
  const inside = names(rest, true);
  if (exact) expect(inside, `${at}: inside`).toEqual([...SHORT].sort());
  for (const name of LONG) expect(inside, `${at}: ${name} stays above`).not.toContain(name);
  for (const p of rest) {
    expect(p, `${at}: ${p.name} at rest`).toMatchObject({ whole: true, within: true });
    if (p.inside) expect(p.lines, `${at}: ${p.name} on one line`).toBe(1);
    else expect(p.clear, `${at}: ${p.name} clear of its field`).toBe(true);
  }
  for (const name of [...SHORT, ...LONG]) {
    const control = form.locator(`[name="${name}"]`);
    const state = async () => (await placed(form)).find((p) => p.name === name)!;
    await control.focus();
    expect(await state(), `${at}: ${name} focused`).toMatchObject(PLACED);
    await control.fill(TYPED[name] ?? 'Een antwoord dat blijft staan');
    await control.blur();
    expect(await state(), `${at}: ${name} filled`).toMatchObject(PLACED);
    expect((await state()).inside, `${at}: ${name} does not jump`).toBe(inside.includes(name));
    await control.fill('');
    await control.blur();
  }
  await autofilled(page, form, async (name) => {
    const state = (await placed(form)).find((p) => p.name === name)!;
    expect(state, `${at}: ${name} autofilled`).toMatchObject(PLACED);
  });
  await settled(page);
}

const SIZES = [
  ['desktop', 1366, '16px'],
  // The action area under the text, as wide as the page: wider than its fields, which stop at 40ch.
  ['tablet', 768, '16px'],
  ['phone', 390, '16px'],
  ['320px', 320, '16px'],
  ['320px-200', 320, '200%'],
] as const;

export async function exerciseCompactLabels(page: Page, stamp: string) {
  const site = `labels-${stamp}`;
  const email = `${site}@probe.test`;
  const { itemId, close } = await fixture(site, email);
  const action = page.locator('.campaign-action form.signup');
  const blockFrame = page.locator('.block.form:not(.campaign-action .block)');
  const block = blockFrame.locator('form.signup');
  // In a window taller than the form, so the sticky site header never stands over it.
  const shot = async (name: string, target: Locator) => {
    const path = test.info().outputPath(`${name}.png`);
    const { width } = page.viewportSize()!;
    await page.setViewportSize({ width, height: 4000 });
    await settled(page);
    await target.screenshot({ path, scale: 'css' });
    await page.setViewportSize({ width, height: 900 });
    await settled(page);
    await test.info().attach(name, { path, contentType: 'image/png' });
  };

  for (const [path, view] of [
    [`/${site}/petitie`, 'landing-nl'],
    [`/${site}/en/petitie`, 'landing-en'],
    [`/${site}/gewoon`, 'card-nl'],
    [`/${site}/en/gewoon`, 'card-en'],
  ] as const) {
    for (const [size, width, text] of SIZES) {
      const at = `${view} ${size}`;
      await page.setViewportSize({ width, height: 900 });
      expect((await page.goto(path))?.status(), at).toBe(200);
      await setTextSize(page, text);
      if (isA11y()) await settled(page);
      // One form per definition on a page, and the teaser has none.
      await expect(action, at).toHaveCount(1);
      await expect(block, at).toHaveCount(1);
      await expectAbove(block, `${at}, form block`);
      if (isA11y()) {
        await shot(`${view}-${size}-action`, page.locator('.campaign-action:has(form)'));
        await shot(`${view}-${size}-block`, blockFrame);
        await expectCompact(page, action, at, text === '16px');
      } else await expectAbove(action, `${at}, without JavaScript`);
      await layoutGate(page, at, 'main');
      if (isA11y()) await expectNoAxeViolations(page, { label: at });
    }
  }
  await page.setViewportSize({ width: 1366, height: 900 });

  // A refused post: the server fills the fields in again, the summary links to the field, and the
  // error and the help are still the field's description. The second try is accepted.
  await page.goto(`/${site}/petitie`);
  if (isA11y()) {
    // Tab runs in reading order, and a click on a label inside its field lands in that field.
    await action.locator('[name="email"]').focus();
    const label = (await action.locator('label', { hasText: 'Plaats' }).boundingBox())!;
    await page.mouse.click(label.x + label.width / 2, label.y + label.height / 2);
    await expect(action.locator('[name="city"]')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(action.locator('[name="why"]')).toBeFocused();
  }
  await expect(action.locator('[name="city"]')).toHaveAttribute('required', '');
  await action.getByLabel('E-mailadres').fill('lezer@probe');
  await action.getByLabel('Plaats').fill('Rotterdam');
  await action.getByLabel('Telefoon').fill(TYPED['phone']!);
  await action.getByLabel('Bericht').fill('Een bericht\nvan twee regels');
  for (const consent of await action.locator('input[type="checkbox"][required]').all())
    await consent.check();
  await action.locator('button[type="submit"]').click();
  const summary = action.locator('.error-summary');
  await expect(summary).toBeVisible();
  const address = action.getByLabel('E-mailadres');
  await expect(address).toHaveAttribute('aria-invalid', 'true');
  await expect(address).toHaveAttribute('aria-describedby', /-error/);
  await expect(action.getByLabel('Bericht')).toHaveAttribute('aria-describedby', /-help/);
  await expect(action.getByLabel('Plaats')).toHaveValue('Rotterdam');
  for (const p of await placed(action))
    expect(p, `after a refusal: ${p.name}`).toMatchObject(PLACED);
  if (isA11y()) {
    expect(names(await placed(action), true)).toEqual([...SHORT].sort());
    await expectNoAxeViolations(page, { label: 'compact labels after a refusal' });
    await shot('landing-nl-refused', page.locator('.campaign-action:has(form)'));
    // A text longer than its field scrolls under the label's opaque strip, in both colour schemes.
    const note = action.getByLabel('Bericht');
    const before = await note.inputValue();
    await note.fill(
      Array.from({ length: 40 }, (_, i) => `Regel ${i + 1} van een brief`).join('\n')
    );
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme });
      await note.evaluate((t) => (t.scrollTop = 45));
      expect(await note.evaluate((t) => t.scrollTop), 'the field scrolls').toBeGreaterThan(0);
      const strip = action.locator('label', { hasText: 'Bericht' });
      const paint = await note.evaluate((t) => getComputedStyle(t).backgroundColor);
      await expect(strip).toHaveCSS('background-color', paint);
      await shot(`landing-nl-scrolled-${colorScheme}`, page.locator('.campaign-action:has(form)'));
    }
    await note.fill(before);
  }
  await summary.getByRole('link').first().click();
  await expect(address).toBeFocused();
  await address.fill('lezer@probe.test');
  await action.locator('button[type="submit"]').click();
  await expect(page.locator('.campaign-intro .lead')).toBeVisible();
  await expect(page.locator('main form[method="post"]')).toHaveCount(0);

  // The preview renders the same two presentations, and posts nothing.
  const preview = `/admin/${site}/preview/item/${itemId}?locale=nl`;
  await login(page, `/admin/${site}`, email);
  await page.goto(preview);
  await expect(action.locator('fieldset[disabled]').first()).toBeVisible();
  await expectAbove(block, 'preview, form block');
  if (isA11y()) expect(names(await placed(action), true), 'preview').toEqual([...SHORT].sort());
  else await expectAbove(action, 'preview without JavaScript');

  // A closed campaign shows where it stands, no form and so no script for one.
  await close();
  await page.goto(`/${site}/petitie`);
  await expect(page.locator('.campaign-stand')).toBeVisible();
  await expect(action).toHaveCount(0);
  await expect(page.locator('script[src="/_form/compact-labels.js"]')).toHaveCount(0);
}
