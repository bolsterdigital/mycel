// The web front rebuilds rules that core or a web helper already owns, and every copy drifts on
// its own (TODO #51): a route that catches `UseCaseError` itself maps `forbidden` to 400, a link
// regex lets through what `isSafeHref` refuses. Until the sweep removes them, each kind of copy
// only goes down, per file, against scripts/gates/web-rules.baseline.json; a rule at zero stays
// at zero. One rule guards the stylesheets instead of a helper: a height in static `vh` is the
// layout viewport, which a mobile browser's toolbar covers, so the theme uses `dvh` or `svh`.
// And the public theme draws no shape with a box-shadow: forced colours (Windows High Contrast)
// drop every shadow, so a frame or a secondary button made of one disappears there. Not counted:
// `box-shadow: none`, and the focus halo beside the outline (MY-272), which only adds contrast
// where the author's colours apply; forced colours keep the outline itself.
// And the admin's own markup reaches the browser through two helpers, because a hydrated page can
// mount it later, where Trusted Types refuse a copied script tag and a plain string.
// And a catalog key that is written out or built from a closed union is proven by the type, so
// `as UiKey` is left for a key that comes from data (a block's field name, a server's table).
// And a counted phrase picks its form through `plural` (the language's CLDR rules), never with a
// `.one` key chosen by `n === 1`; and the stylesheets use logical properties, so a site in a
// right-to-left language (`dir` from its locale) mirrors without a second stylesheet.
// And a section of an admin screen takes its heading from `Section` or `SettingsSection`, so its
// size and spacing are the same everywhere; a bare `<h2>` is left for a dialog, a card or a panel.
// And a button on the site names its class: the bare element has no look there (theme/forms.css),
// and a form's own button once stayed bare, so it missed the shape and the hover of every other one.
// And an admin screen folds through `Fold`, never with a `<details>` of its own: 41 files had one,
// and half of them showed the browser's bare triangle.
// Run by `npm run lint:infra`, offline.
// Rejected: one-home.test.mjs (it allows no copy at all, and these have dozens until the sweep),
// and one total per rule (a removed copy and a new one elsewhere cancel out silently).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTest, readAll, readJson, stripComments, walk } from '../lib/repo.mjs';

export const BASELINE = 'scripts/gates/web-rules.baseline.json';
const WEB = 'apps/web/src/';
const ROUTES = `${WEB}routes/`;

/** `{ key: [what, pattern, scope, except] }`: a copy of `what` is `pattern` in a source under
 *  `scope` (one or a list), and not under `except` (the catalogue, which shows the parts
 *  themselves). */
export const RULES = {
  'use-case-catch': [
    'a UseCaseError caught by hand in a route (use act or failureOf from lib/server/admin)',
    /instanceof\s+UseCaseError\b/g,
    ROUTES,
  ],
  'error-copy': [
    'an error message written in a route (throw a catalogue key)',
    /\berror\(\s*\d{3}\s*,\s*['"`]/g,
    ROUTES,
  ],
  'admin-script-tag': [
    'a script tag in an admin component (use AdminScript: Trusted Types refuse its copy on a later mount)',
    /<script[^>]*\ssrc=/g,
    `${WEB}lib/admin/`,
  ],
  'admin-route-script-tag': [
    'a script tag in an admin route (use AdminScript: Trusted Types refuse its copy on a later mount)',
    /<script[^>]*\ssrc=/g,
    `${ROUTES}(admin)/`,
  ],
  'admin-raw-html': [
    'raw {@html} in an admin component (use renderedHtml: Trusted Types refuse a string on a later mount)',
    /\{@html\s+(?!renderedHtml\()/g,
    `${WEB}lib/admin/`,
  ],
  'admin-route-raw-html': [
    'raw {@html} in an admin route (use renderedHtml: Trusted Types refuse a string on a later mount)',
    /\{@html\s+(?!renderedHtml\()/g,
    `${ROUTES}(admin)/`,
  ],
  'admin-route-heading': [
    'a bare <h2> in an admin route (use Section or SettingsSection from lib/admin/ui)',
    /<h2\b/g,
    `${ROUTES}(admin)/`,
    `${ROUTES}(admin)/admin/[tenant]/_ui/`,
  ],
  'admin-details': [
    'a <details> in an admin screen (use Fold, or the part that fits, from lib/admin/ui)',
    /<details\b/g,
    [`${WEB}lib/admin/`, `${WEB}lib/editor/`, `${ROUTES}(admin)/`],
    `${WEB}lib/admin/ui/`,
  ],
  'link-regex': [
    'a link scheme matched by hand (use isSafeHref from @mycel/core)',
    /https\?:/g,
    WEB,
  ],
  'locale-fallback': [
    'a localised value picked by hand (use pick or pickAny from @mycel/core)',
    /Object\.values\([^()]*\)\s*(?:\[0\]|\.find\()/g,
    WEB,
  ],
  'english-default': [
    'a fallback to English written by hand (use langOf from i18n)',
    /\?\?\s*['"]en['"]/g,
    WEB,
  ],
  'uuid-regex': [
    'a UUID pattern written by hand (use isUuid from @mycel/core)',
    /\[0-9a-f\]\{8\}/gi,
    WEB,
  ],
  'ui-key-cast': [
    'a catalog key cast by hand (a key the type can prove takes `as const`, a refusal `refusalCopy`)',
    /\bas UiKey\b/g,
    WEB,
  ],
  'viewport-height': [
    'a height in static vh (use dvh, or svh for a minimum that must not jump)',
    /(?<![\w-])\d+(?:\.\d+)?vh\b/g,
    WEB,
  ],
  'plural-by-hand': [
    'a plural form chosen by hand in a route (use plural from i18n)',
    /\.(?:one|many)['"`]|\?\s*['"]one['"]/g,
    ROUTES,
  ],
  'plural-by-hand-lib': [
    'a plural form chosen by hand in a component (use plural from i18n)',
    /\.(?:one|many)['"`]|\?\s*['"]one['"]/g,
    `${WEB}lib/`,
  ],
  'physical-css': [
    'a physical left or right in a stylesheet (use the logical property: inline-start, inline-end)',
    /\b(?:margin|padding|border)-(?:left|right)\b|\b(?:float|clear|text-align)\s*:\s*(?:left|right)\b|(?<![\w-])(?:left|right)\s*:\s*-?[\d.]+[a-z%]*\s*;/g,
    WEB,
  ],
  'public-bare-button': [
    'a button without a class on the site (use class="button": the bare element has no look there)',
    /<button\b(?=[\s>])(?![^>]*\sclass[=:])/g,
    [`${WEB}lib/blocks/`, `${WEB}lib/components/`, `${ROUTES}(public)/`],
    // The frame of a managed video: a document of its own, with its own stylesheet.
    `${ROUTES}(public)/[tenant]/_video/`,
  ],
  'public-box-shadow': [
    'a box-shadow in the public theme (forced colours drop it; draw a shape with a border or outline)',
    /\bbox-shadow\s*:(?!\s*(?:none|0 0 0 2px var\(--color-focus-halo\))\s*;)/g,
    `${WEB}lib/theme/base.css`,
  ],
};

/** `{ key: { path: count } }` of every copy in `files`, tests and comments left out. */
export function countCopies(files, rules = RULES) {
  const counts = Object.fromEntries(Object.keys(rules).map((key) => [key, {}]));
  for (const { path, text } of files) {
    if (isTest(path)) continue;
    const code = stripComments(text).replace(/<!--[\s\S]*?-->/g, '');
    for (const [key, [, pattern, scope, except]] of Object.entries(rules)) {
      if (![scope].flat().some((s) => path.startsWith(s))) continue;
      if (except && path.startsWith(except)) continue;
      const n = (code.match(pattern) ?? []).length;
      if (n) counts[key][path] = n;
    }
  }
  return counts;
}

/** What grew past the baseline, and what shrank below it so the baseline can follow. */
export function ratchet(counts, baseline, rules = RULES) {
  const grew = [];
  const shrank = [];
  for (const [key, [what]] of Object.entries(rules)) {
    const now = counts[key] ?? {};
    const then = baseline[key] ?? {};
    for (const [p, n] of Object.entries(now))
      if (n > (then[p] ?? 0)) grew.push(`${p}: ${n}× ${what} (baseline ${then[p] ?? 0})`);
    for (const [p, n] of Object.entries(then))
      if ((now[p] ?? 0) < n) shrank.push(`${key} ${p}: ${now[p] ?? 0} (baseline ${n})`);
  }
  for (const key of Object.keys(baseline))
    if (!(key in rules)) shrank.push(`${key}: no such rule; remove it`);
  return { grew, shrank };
}

const sources = () => readAll(walk(WEB, { match: (p) => /\.(?:[cm]?[jt]s|svelte|css)$/.test(p) }));

test('copies of core and helper rules in the web front only go down', () => {
  const files = sources();
  assert.ok(files.length > 100, 'found the web sources');
  const { grew, shrank } = ratchet(countCopies(files), readJson(BASELINE));
  assert.deepEqual(grew, [], 'use the helper the rule names instead');
  assert.deepEqual(shrank, [], `fewer copies: lower these entries in ${BASELINE}`);
});

test('each rule sees its copy, within its scope, and not in comments or tests', () => {
  const lib = `${WEB}lib/x.ts`;
  const route = `${ROUTES}a/+page.server.ts`;
  const view = `${ROUTES}a/+page.svelte`;
  assert.deepEqual(
    countCopies([
      {
        path: route,
        text: [
          'if (e instanceof UseCaseError) return fail(400);',
          "throw error(404, 'Not found');",
          'throw error(403, `${cap}`);',
          'const lang = locals.lang ?? "en";',
          'const ID = /^[0-9a-f]{8}-[0-9a-f]{4}$/;',
        ].join('\n'),
      },
      { path: view, text: '<script>if (/^(https?:\\/\\/|mailto:)/.test(h)) ok();</script>' },
      {
        path: `${WEB}lib/x.css`,
        text: '.a { min-height: 100vh; height: 100dvh; max-height: calc(50.5vh - 1rem); }\n/* 100vh */',
      },
      {
        path: lib,
        text: [
          'const t = title[locale] ?? Object.values(title)[0];',
          "const s = map[l] || Object.values(map).find((x) => x) || '';",
          'e instanceof UseCaseError;',
          "error(500, 'x');",
          'Object.values(value).every((v) => v === "");',
        ].join('\n'),
      },
      {
        path: `${WEB}lib/theme/base.css`,
        text: '.a { box-shadow: inset 0 0 0 2px; transition: box-shadow 0.1s; }\n/* box-shadow: 0 */\n.f:focus-visible { box-shadow: 0 0 0 2px var(--color-focus-halo); }\n.g { box-shadow: none; }',
      },
      { path: `${WEB}lib/theme/admin.css`, text: '.b { box-shadow: 0 1px 2px; }' },
      {
        path: `${WEB}lib/admin/x.svelte`,
        text: '<script src="/_admin/a.js"></script>{@html a}{@html renderedHtml(a)}<script lang="ts">',
      },
      {
        path: `${ROUTES}(admin)/a/+page.svelte`,
        text: '<script type="module" src="/_admin/a.js"></script>{@html a}<h2 id="a">A</h2>',
      },
      { path: `${ROUTES}(admin)/admin/[tenant]/_ui/+page.svelte`, text: '<h2>A part</h2>' },
      { path: `${ROUTES}b/+page.server.ts`, text: "// e instanceof UseCaseError ?? 'en'" },
      { path: `${ROUTES}b/x.test.ts`, text: 'e instanceof UseCaseError' },
      { path: `${WEB}lib/k.ts`, text: 't(`a.${b}` as UiKey); t(c as const)' },
      {
        path: `${ROUTES}c/+page.svelte`,
        text: "t(n === 1 ? 'a.count.one' : 'a.count.many'); plural(t, 'a.count', n)",
      },
      { path: `${WEB}lib/p.ts`, text: "t(`${key}.${n === 1 ? 'one' : 'other'}`)" },
      {
        path: `${WEB}lib/y.css`,
        text: '.a { float: left; margin-left: 1rem; left: -10px; inset-inline-start: 0; }\n.b { padding-inline: 0; }',
      },
      {
        path: `${ROUTES}(public)/d/+page.svelte`,
        text: '<!-- <button> --><button type="submit">A</button><button\n  type="submit"\n  class="button">B</button>',
      },
      {
        path: `${ROUTES}(admin)/d/+page.svelte`,
        text: '<button type="submit">A</button><!-- a <details> --><details class="x"></details>',
      },
      { path: `${WEB}lib/editor/x.svelte`, text: '<details\n  open></details>' },
      { path: `${WEB}lib/admin/ui/fold/Fold.svelte`, text: '<details></details>' },
      { path: `${WEB}lib/components/x.svelte`, text: '<details></details>' },
      { path: `${WEB}lib/z.ts`, text: 'view.posAtCoords({ left: event.clientX, top: 0 });' },
      { path: 'packages/core/src/x.ts', text: "e instanceof UseCaseError; x ?? 'en'" },
    ]),
    {
      'use-case-catch': { [route]: 1 },
      'error-copy': { [route]: 2 },
      'admin-script-tag': { [`${WEB}lib/admin/x.svelte`]: 1 },
      'admin-route-script-tag': { [`${ROUTES}(admin)/a/+page.svelte`]: 1 },
      'admin-raw-html': { [`${WEB}lib/admin/x.svelte`]: 1 },
      'admin-route-raw-html': { [`${ROUTES}(admin)/a/+page.svelte`]: 1 },
      'admin-route-heading': { [`${ROUTES}(admin)/a/+page.svelte`]: 1 },
      'admin-details': {
        [`${ROUTES}(admin)/d/+page.svelte`]: 1,
        [`${WEB}lib/editor/x.svelte`]: 1,
      },
      'link-regex': { [view]: 1 },
      'locale-fallback': { [lib]: 2 },
      'english-default': { [route]: 1 },
      'uuid-regex': { [route]: 1 },
      'ui-key-cast': { [`${WEB}lib/k.ts`]: 1 },
      'viewport-height': { [`${WEB}lib/x.css`]: 2 },
      'public-box-shadow': { [`${WEB}lib/theme/base.css`]: 1 },
      'plural-by-hand': { [`${ROUTES}c/+page.svelte`]: 2 },
      'plural-by-hand-lib': { [`${WEB}lib/p.ts`]: 1 },
      'public-bare-button': { [`${ROUTES}(public)/d/+page.svelte`]: 1 },
      'physical-css': { [`${WEB}lib/y.css`]: 3 },
    }
  );
});

test('a new copy and a removed one are both reported, and a dropped rule too', () => {
  const [what] = RULES['uuid-regex'];
  assert.deepEqual(
    ratchet(
      { 'uuid-regex': { 'a.ts': 2, 'b.ts': 1 } },
      { 'uuid-regex': { 'a.ts': 1, 'c.ts': 1 }, 'gone-rule': {} }
    ),
    {
      grew: [`a.ts: 2× ${what} (baseline 1)`, `b.ts: 1× ${what} (baseline 0)`],
      shrank: ['uuid-regex c.ts: 0 (baseline 1)', 'gone-rule: no such rule; remove it'],
    }
  );
});
