// The form of one announcement bar, rendered as the admin serves it: which buttons it has for a new
// bar, one that is on and one that is over, and that every field says in its description what it
// gives when it stays empty. `static/_admin/announcement-preview.js` finds the fields and the places
// of the sentences by name, so those names are checked here too.
import type { Component } from 'svelte';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { BarFacts } from '#lib/admin/announcements/words.js';
import { readBar } from '#lib/server/announcements/admin.js';
import Page from './+page.svelte';

const Form = Page as unknown as Component<{ data: object; form: object | null }>;
const facts: BarFacts = {
  label: 'LABEL',
  text: 'TEXT',
  action: 'ACTION',
  end: 'END',
  when: 'WHEN',
  others: null,
  warning: null,
};
const data = {
  locale: 'en',
  contentLocale: 'nl',
  tenant: { slug: 'probe', name: 'Probe', locales: ['nl', 'en'] },
  bar: null as object | null,
  values: readBar(() => null),
  items: [{ id: 'item', label: 'Over ons (/over)' }],
  facts,
  canPublish: true,
  refused: null,
  namedZone: null,
};
const html = (more: object = {}, form: object | null = null) =>
  render(Form, { props: { data: { ...data, ...more }, form } }).body.replace(/<!--[^]*?-->/g, '');
/** Every action the screen can post to, in order; the first is also what Enter does. */
const steps = (body: string) =>
  [...body.matchAll(/ (?:form)?action="\?\/(\w+)"/g)].map(([, step]) => step);
const stored = (more: object) => ({ bar: { id: 'b', version: 4, state: 'showing', ...more } });

describe('the form of an announcement bar', () => {
  it('puts a new bar on the site or keeps it a draft, and a bar without that right a draft', () => {
    expect(steps(html())).toEqual(['publish', 'save', 'save']);
    const writer = html({ canPublish: false });
    expect(steps(writer)).toEqual(['save']);
    expect(writer).toContain('Save as draft');
  });

  it('saves a bar that is on, takes it off or deletes it; one that is over is off by itself', () => {
    expect(steps(html(stored({ on: true })))).toEqual(['save', 'unpublish', 'delete']);
    expect(steps(html(stored({ on: true, state: 'over' })))).toEqual(['save', 'delete']);
    expect(steps(html(stored({ on: false })))).toEqual(['publish', 'save', 'save', 'delete']);
    expect(html(stored({ on: true }))).toMatch(/name="baseVersion" value="4"/);
  });

  it('describes each field with what it gives when empty', () => {
    const body = html();
    for (const [name, words] of [
      ['label', 'LABEL'],
      ['text', 'TEXT'],
      ['action', 'ACTION'],
      ['endsAt', 'END'],
    ] as const) {
      const input = body.match(new RegExp(`<input[^>]* name="${name}"[^>]*>`))![0];
      expect(input).toMatch(new RegExp(`aria-describedby="[^"]*\\bbar-${name}-default"`));
      expect(body).toMatch(new RegExp(`id="bar-${name}-default"[^>]*>${words}<`));
    }
  });

  it('has every field and every place the script of the preview looks for', () => {
    const body = html();
    for (const name of Object.keys(data.values))
      expect(body, name).toMatch(new RegExp(`<(input|select)[^>]* name="${name}"`));
    for (const name of Object.keys(facts)) expect(body).toContain(`data-fact="${name}"`);
    // An empty sentence takes no room, and a warning goes with its box.
    expect(body).toMatch(/data-fact="others" hidden/);
    const hidden = /data-fact-box(="")? hidden/;
    expect(body).toMatch(hidden);
    expect(html({ facts: { ...facts, warning: 'WARNING' } })).not.toMatch(hidden);
  });

  it('marks the field a refusal is about, and after a conflict repeats what was typed', () => {
    const values = { ...data.values, target: 'item', endsAt: '2027-01-01T09:00' };
    const error = 'admin.announcement.error.endBeforeBegin';
    const refused = html({}, { action: 'save', error, field: 'endsAt', values });
    expect(refused).toMatch(/<input[^>]* name="endsAt"[^>]* aria-invalid="true"/);
    expect(refused).toContain('value="2027-01-01T09:00"');
    const conflict = html(
      { values: { ...values, text: 'Theirs' } },
      {
        action: 'save',
        error: 'admin.announcement.error.conflict',
        mine: { ...values, text: 'Mine' },
      }
    );
    expect(conflict).toContain('value="Theirs"');
    expect(conflict).toMatch(/role="alert"[^]*Mine/);
  });
});
