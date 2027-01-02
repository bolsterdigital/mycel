// Component test of what stands behind a fold in the form builder (admin-patterns.md, Fold),
// rendered with `svelte/server` as the admin serves it: the line under a fold says what is stored,
// what was refused stands open, and no fold stands in another. That these screens draw no
// `<details>` of their own is scripts/gates/web-rules.test.mjs; their look at 320 CSS px and 200%
// text is measured in the flows (e2e/lib/forms).
import { describe, expect, it } from 'vitest';
import type { ComponentProps } from 'svelte';
import { render } from 'svelte/server';
import type { FormDefinition, FormField, FormMailAction, FormMailTemplate } from '@mycel/core';
import Condition from './Condition.svelte';
import Feeds from './Feeds.svelte';
import Mail from './mail/Mail.svelte';
import NotificationEditor from './mail/NotificationEditor.svelte';

const both = (nl: string, en: string) => ({ nl, en });
const fields: FormField[] = [
  {
    id: 'subject',
    name: 'subject',
    type: 'choice',
    label: both('Onderwerp', 'Subject'),
    required: false,
    options: [{ value: 'sighting', label: both('Waarneming', 'Sighting') }],
  },
  { id: 'email', name: 'email', type: 'email', label: both('E-mail', 'Email'), required: true },
];
const sighting = { op: 'equals', fieldId: 'subject', value: 'sighting' } as const;
const words = { fields, locale: 'nl', fallback: 'nl' };

/** Every fold in the order of the page: its words, the line under them, open or not, how deep. */
function folds(body: string) {
  const html = body.replace(/<!--[^]*?-->/g, '');
  const summary =
    /<details([^>]*)>\s*<summary[^>]*>(?:<svg[^]*?<\/svg><span>([^<]*)<\/span>(?:<span[^>]*>([^<]*)<\/span>)?|([^<]*))<\/summary>|<\/details>/g;
  let depth = 0;
  return [...html.matchAll(summary)].flatMap(([whole, attributes, label, current, button]) => {
    if (whole === '</details>') return ((depth -= 1), []);
    depth += 1;
    return { label: label ?? button, current, open: / open(?:=|\s|$)/.test(attributes!), depth };
  });
}

describe('a condition', () => {
  const html = (props: Partial<ComponentProps<typeof Condition>>) =>
    render(Condition, { props: { ...words, prefix: 'when', label: 'Wanneer', ...props } }).body;
  const places = (body: string) => body.match(/name="when\.\d\.field"/g)?.length;
  const posted = (...used: number[]) => ({
    'when.mode': 'and',
    ...Object.fromEntries(used.map((i) => [`when.${i}.field`, 'subject'])),
  });

  it('says what is stored under its fold, which is closed until a post comes back', () => {
    const fold = (props: Partial<ComponentProps<typeof Condition>>) =>
      folds(html({ fold: true, ...props }));
    const at = { label: 'Wanneer', open: false, depth: 1 };
    expect(fold({})).toEqual([{ ...at, current: 'Altijd' }]);
    expect(fold({ value: sighting })).toEqual([
      { ...at, current: 'Onderwerp gelijk aan Waarneming' },
    ]);
    // Neither the stored nor the posted words are what holds now, so there is no line.
    expect(fold({ value: sighting, posted: posted(0) })).toEqual([
      { ...at, current: undefined, open: true },
    ]);
    // "Always" was posted over a stored condition.
    expect(fold({ value: sighting, posted: { 'when.mode': '' } })).toEqual([
      { ...at, current: 'Altijd' },
    ]);
  });
  it('stands without a fold where it is in one already', () => {
    expect(folds(html({ value: sighting }))).toEqual([]);
  });
  it('shows the places in use and one more, at least two and at most eight', () => {
    const many = (n: number) => ({ op: 'and' as const, conditions: Array(n).fill(sighting) });
    expect(places(html({}))).toBe(2);
    expect(places(html({ value: sighting }))).toBe(2);
    expect(places(html({ value: many(3) }))).toBe(4);
    expect(html({ value: many(3) })).toContain('lege plek');
    expect(places(html({ value: many(8) }))).toBe(8);
    expect(html({ value: many(8) })).not.toContain('lege plek');
    // A refused post keeps every place it used, also after one that was left empty.
    expect(places(html({ posted: posted(0, 3) }))).toBe(5);
  });
});

describe('the notifications of a form', () => {
  const template: FormMailTemplate = { id: 'news', subject: both('Hoi', 'Hi'), text: both('', '') };
  const notification: FormMailAction = {
    id: 'n1',
    kind: 'notification',
    enabled: true,
    recipients: ['team@example.org', 'desk@example.org'],
    when: sighting,
    template: { templateId: 'news' },
  };
  const receipt: FormMailAction = {
    id: 'r1',
    kind: 'receipt',
    enabled: true,
    recipients: [],
    when: sighting,
    template: {},
  };
  const form: FormDefinition = {
    id: '01900000-0000-7000-8000-000000000001',
    kind: 'signup',
    list: 'news',
    consentTextVersion: 'v1',
    minFillSeconds: 3,
    fields,
    submitLabel: both('Meld aan', 'Sign up'),
    thankYou: both('Dank', 'Thanks'),
  };
  const html = (edit: string, props: Partial<ComponentProps<typeof Mail>> = {}) =>
    render(Mail, {
      props: {
        form,
        state: {
          version: 1,
          value: {
            templates: [template],
            forms: [{ formId: form.id, enabled: true, actions: [notification, receipt] }],
          },
        },
        locale: 'nl',
        locales: ['nl', 'en'],
        fallback: 'nl',
        post: '?/settings',
        base: '/admin/a/forms/b',
        edit,
        context: new URLSearchParams(),
        editable: true,
        ...props,
      },
    }).body;

  const own = (props: Partial<ComponentProps<typeof NotificationEditor>> = {}) =>
    render(NotificationEditor, {
      props: {
        form,
        state: { version: 1, value: { templates: [template], forms: [] } },
        post: '?/settings',
        query: '',
        locale: 'nl',
        locales: ['nl', 'en'],
        fallback: 'nl',
        shown: 'nl',
        editable: true,
        ...props,
      },
    }).body;

  it('say in grey what an empty text becomes: the template, or the words of Mycel', () => {
    const grey = (body: string, name: string) =>
      new RegExp(`name="${name}"[^>]*placeholder="([^"]*)"`).exec(body)?.[1];
    expect(grey(own(), 'subject.en')).toBe('New form submission');
    expect(grey(own(), 'subject.nl')).toBe('Nieuwe formulierinzending');
    expect(grey(own({ action: notification }), 'subject.en')).toBe('Hi');
  });
  it('have no fold in a fold on their own page', () => {
    for (const action of [undefined, notification])
      expect(folds(own({ action })).filter(({ depth }) => depth > 1)).toEqual([]);
  });
  it('are rows that lead to their page, with the templates in the one fold', () => {
    const body = html('');
    expect(folds(body)).toEqual([
      { label: 'Herbruikbare templates', current: 'news', open: false, depth: 1 },
    ]);
    expect(body).toMatch(/href="[^"]*\/settings\/notifications\/n1"/);
    expect(body).toContain('Aan · Onderwerp gelijk aan Waarneming');
    // A form that asks for an opt-in and still has a receipt says so in sight.
    expect(body).toMatch(/href="[^"]*editMail=receipt#form-notifications"/);
  });
  it.each(['confirmation', 'receipt', 'template:news', 'template:'])(
    'have no fold in a fold while %s is edited',
    (edit) => {
      const found = folds(html(edit));
      expect(found.length).toBeGreaterThan(0);
      expect(found.filter(({ depth }) => depth > 1)).toEqual([]);
      expect(found.at(-1)).toMatchObject({ open: edit.startsWith('template:') });
    }
  );
  it('offer a template only where there is one', () => {
    expect(own({ action: notification })).toMatch(/<option value="news" selected[^>]*>news/);
    const none = { version: 1, value: { templates: [], forms: [] } };
    expect(own({ state: none })).not.toContain('name="templateId"');
  });
  it('show someone who may only read everything there is, in no more than one fold', () => {
    const body = html('', { editable: false });
    // An address breaks after its @.
    expect(body).toMatch(/desk@(<!--.*?-->|<wbr\/?>)*example\.org/);
    expect(body).not.toContain('editMail=');
    expect(body).not.toContain('notifications/new');
    const page = own({ action: notification, editable: false });
    expect(page).toContain('value="desk@example.org"');
    expect(page).not.toContain('removeAction');
    expect(folds(body).filter(({ depth }) => depth > 1)).toEqual([]);
  });
});

describe('the feeds of a form', () => {
  const formId = '01900000-0000-7000-8000-000000000001';
  const feed = {
    id: 'news',
    formId,
    enabled: true,
    connectionId: null,
    connectionVersion: null,
    scope: 'news',
    mapping: [{ fieldId: 'email', target: 'email' }],
  };
  const open = (refused?: string) =>
    folds(
      render(Feeds, {
        props: {
          form: { id: formId, fields, list: 'news' },
          state: { version: 1, value: { feeds: [feed] } },
          connections: [],
          availability: [{ id: 'news', failure: 'authorization' }],
          locale: 'nl',
          editable: true,
          refused,
        } as unknown as ComponentProps<typeof Feeds>,
      }).body
    ).map(({ label, open }) => [label, open]);

  it('open the one that was refused, and the new one for an id no feed has', () => {
    expect(open()).toEqual([
      ['news', false],
      ['Feed toevoegen', false],
    ]);
    expect(open('news')).toEqual([
      ['news', true],
      ['Feed toevoegen', false],
    ]);
    expect(open('other')).toEqual([
      ['news', false],
      ['Feed toevoegen', true],
    ]);
  });
});
