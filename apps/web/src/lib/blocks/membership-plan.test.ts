// What a membership form shows a visitor (ADR 050 rule 9): while the site cannot take a payment
// its name and prices with no field, button or form, and otherwise the form it always was.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import type { FormDefinition } from '@mycel/core';
import { blockCopy } from './copy.js';
import Form from './Form.svelte';
import { toRenderForm } from './render-form.js';

const definition = {
  id: '00000000-0000-4000-8000-000000000001',
  kind: 'membership',
  list: 'members',
  fields: [{ id: 'email', name: 'email', type: 'email', label: { nl: 'E-mail' }, required: true }],
  submitLabel: { nl: 'Word lid' },
  thankYou: { nl: 'Dank' },
  consentTextVersion: 'v1',
  minFillSeconds: 3,
} as unknown as FormDefinition;

const html = (
  payable: boolean,
  title?: string,
  locale = 'nl',
  newsletter?: { href: string; label: string }
) => {
  const form = toRenderForm(
    {
      form: definition,
      membership: {
        name: { nl: 'Vrienden', en: 'Friends' },
        prices: { month: 500, year: 5000 },
        payable,
      },
    },
    locale,
    'nl'
  )!;
  if (newsletter) form.membership!.plan!.newsletter = newsletter;
  return render(Form, {
    props: {
      form,
      variant: 'card',
      width: 'content',
      model: { locale, copy: blockCopy(locale) },
      state: null,
      ...(title ? { title } : {}),
    },
    // Svelte's markers stand inside an element whose tag is a value.
  } as never).body.replace(/<!--.*?-->/g, '');
};

describe('a membership form', () => {
  it('shows the prices and nothing to fill in while the site cannot take a payment', () => {
    const body = html(false);
    expect(body).not.toMatch(/<(form|input|button|select|textarea|a)\b/);
    expect(body).toMatch(/<h2[^>]*>Vrienden<\/h2>/);
    expect(body).toMatch(/<strong>€\s5<\/strong> <span>per maand/);
    expect(body).toMatch(/<strong>€\s50<\/strong> <span>per jaar/);
    expect(body).toMatch(/<h3[^>]*>Je kunt hier nog geen lid worden<\/h3>/);
    expect(html(false, undefined, 'en')).toContain('You cannot become a member here yet');
  });

  it('offers the newsletter in its place where the site chose one, as a link', () => {
    const newsletter = { href: '/_forms/1', label: 'Ontvang de nieuwsbrief' };
    const body = html(false, undefined, 'nl', newsletter);
    expect(body).toMatch(/<a [^>]*href="\/_forms\/1"[^>]*>Ontvang de nieuwsbrief<\/a>/);
    expect(body).toContain('dan hoor je het zodra het kan');
    expect(body).not.toMatch(/<(form|input|button|select|textarea)\b/);
  });

  it('puts the name under the title of the block', () => {
    const body = html(false, 'Steun ons');
    expect(body).toMatch(/<h2[^>]*>Steun ons<\/h2>/);
    expect(body).toMatch(/<h3[^>]*>Vrienden<\/h3>/);
    expect(body).toMatch(/<h4[^>]*>Je kunt/);
  });

  it('is the form with its prices to choose from once it can', () => {
    const body = html(true);
    expect(body).toContain('<form');
    expect(body.match(/name="membership-interval"/g)).toHaveLength(2);
    expect(body).not.toContain('class="plan"');
  });
});
