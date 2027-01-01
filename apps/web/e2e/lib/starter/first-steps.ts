// The first steps on the dashboard of a site that came filled and is still closed, in both projects,
// so also without JavaScript. Each row leads to the screen the step is done on, and beside it stands
// the hoster's page about it. Looking at the site is done by looking, and the way back shows the
// tick. The member puts the block away and brings it back, and it is gone once every step is done.
// What makes a step done, that it stays done and that putting away is per person are core's
// `starter/steps.test.ts`; the address of each step is `server/admin/dashboard/first-steps.test.ts`.

import { expect, test, type Page } from '@playwright/test';
import { FirstStep, useCases } from '@mycel/core';
import { tabStops } from '../focus/tab-stops';
import { withInvoker } from '../invoker';
import { login } from '../login';
import { flowLanguage, isA11y } from '../project';
import { measure } from './measure';
import { newTeamSite } from './new-site';

const COPY = {
  nl: {
    title: 'Eerste stappen',
    done: (n: number) => `${n} van 6 klaar`,
    rows: [
      'Bekijk je site',
      'Zet jullie logo en kleuren erin',
      'Maak van het voorbeeld jullie petitie',
      'Teken hem zelf',
      'Nodig een collega uit',
      'Ruim de voorbeelden op',
    ],
    ticked: 'Klaar.',
    open: 'Nog te doen.',
    manual: 'Uitleg',
    upload: 'Uploaden',
    colours: 'Thema',
    saveColours: 'Thema opslaan',
    hide: 'Verberg dit blok',
    hidden: 'De eerste stappen zijn verborgen, alleen voor jou.',
    show: 'Zet ze terug',
    shown: 'De eerste stappen staan weer op je dashboard.',
  },
  en: {
    title: 'First steps',
    done: (n: number) => `${n} of 6 done`,
    rows: [
      'View your site',
      'Put in your logo and colours',
      'Turn the example petition into your own',
      'Sign it yourself',
      'Invite a colleague',
      'Clear the examples',
    ],
    ticked: 'Done.',
    open: 'To do.',
    manual: 'Guide',
    upload: 'Upload',
    colours: 'Theme',
    saveColours: 'Save theme',
    hide: 'Hide this block',
    hidden: 'The first steps are hidden, for you only.',
    show: 'Bring them back',
    shown: 'The first steps are on your dashboard again.',
  },
} as const;

export async function exerciseFirstSteps(page: Page) {
  test.setTimeout(60_000); // a site is made, and three screens of it are measured at three sizes
  const lang = flowLanguage();
  const copy = COPY[lang];
  const site = await newTeamSite(`stappen-${lang}`, { goals: ['petition'] });
  const dashboard = `/admin/${site.slug}`;
  await login(page, dashboard, site.email);

  const block = page.getByRole('region', { name: copy.title });
  const rows = block.getByRole('listitem');
  const row = (step: FirstStep) => rows.nth(FirstStep.options.indexOf(step));
  /** The link of the row itself; the one to the manual opens a tab of its own. */
  const link = (step: FirstStep) => row(step).locator('a:not([target])');
  await expect(block).toContainText(copy.done(0));
  await expect(rows).toHaveCount(6);
  for (const [i, title] of copy.rows.entries()) {
    const own = rows.nth(i).getByRole('link', { name: new RegExp(`^${title}`) });
    await expect(own).toContainText(copy.open);
    // The installation under test has a manual (`ADMIN_MANUAL_URL` in scripts/e2e/e2e.mjs).
    await expect(
      rows.nth(i).getByRole('link', { name: `${copy.manual}: ${title}`, exact: true })
    ).toHaveAttribute('href', `https://manual.example.org/${lang}/${FirstStep.options[i]}`);
  }
  await measure(page, `first-steps-${lang}`);
  if (isA11y()) {
    // The row, then its manual, six times, and the button: each a stop of its own that shows.
    const stops = await tabStops(page, 'section[aria-labelledby="dash-first-steps"]');
    expect(stops).toHaveLength(13);
    expect(stops.filter((stop) => !stop.ring || stop.hidden || stop.struck)).toEqual([]);
  }

  // Past the door of the closed site, and back.
  await link('view').click();
  await expect(page).toHaveURL(`${site.origin}/`);
  await page.goBack();
  await expect(block).toContainText(copy.done(1));
  await expect(link('view')).toContainText(copy.ticked);

  // Every other row opens the screen it names; the petition as a visitor gets it.
  for (const step of FirstStep.options.slice(1)) {
    const href = (await link(step).getAttribute('href'))!;
    expect((await page.goto(href))!.status(), step).toBe(200);
    if (step === 'signature') await expect(page).toHaveURL(`${site.origin}/petitie`);
    else expect(new URL(page.url()).pathname + new URL(page.url()).search, step).toBe(href);
    await page.goto(dashboard);
  }

  // Logo and colours are two screens. The row opens the logo, and a logo alone leaves the step
  // open, so that screen says where the colours are.
  await link('branding').click();
  const logo = page.locator('form[action$="&/brand"]').first();
  await logo.locator('input[type=file]').setInputFiles({
    name: 'mark.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#123456"/></svg>'
    ),
  });
  await logo.getByRole('button', { name: copy.upload, exact: true }).click();
  await expect(page.locator('img.site-logo')).toBeVisible();
  const toColours = page.getByRole('main').getByRole('link', { name: copy.colours, exact: true });
  await measure(page, `first-steps-logo-${lang}`);
  await toColours.click();
  await page.locator('input[name="light.primary.background"]').fill('#123456');
  await page.getByRole('button', { name: copy.saveColours, exact: true }).click();
  await expect
    .poll(() =>
      withInvoker(async (invoker) => {
        const theme = await invoker.run(useCases.getSiteTheme, site.system, {});
        return theme.value.palettes.light.primary.background;
      })
    )
    .toBe('#123456');
  await page.goto(dashboard);
  await expect(block).toContainText(copy.done(2));
  await expect(link('branding')).toContainText(copy.ticked);

  await block.getByRole('button', { name: copy.hide }).click();
  await expect(page.getByText(copy.hidden)).toBeVisible();
  await expect(block).toHaveCount(0);
  await measure(page, `first-steps-hidden-${lang}`);
  expect(await (await page.request.get(dashboard)).text()).not.toContain(copy.title);
  await page.getByRole('button', { name: copy.show }).click();
  await expect(page.getByText(copy.shown)).toBeVisible();
  await expect(block).toContainText(copy.done(2));

  // What a colleague and the site itself finish shows on the next look.
  await withInvoker((invoker) =>
    invoker.run(useCases.inviteMember, site.system, {
      email: `collega-${site.slug}@probe.test`,
      capabilities: ['tenant:admin'],
    })
  );
  await page.goto(dashboard);
  await expect(block).toContainText(copy.done(3));
  await expect(link('team')).toContainText(copy.ticked);
  await withInvoker((_, uow) =>
    uow.run(site.system, (ctx) => ctx.starter.keepSteps(FirstStep.options, new Date()))
  );
  await page.goto(dashboard);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(block).toHaveCount(0);
}
