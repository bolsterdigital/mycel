// Leaving the page of a notification asks only when something would be lost.
import { describe, expect, it } from 'vitest';
import type { FormMailSettings } from '@mycel/core';
import { mailUntouched } from './mail-input.js';

const FORM = '01900000-0000-7000-8000-000000000001';
const OTHER = '01900000-0000-7000-8000-000000000002';
const saved: FormMailSettings = {
  templates: [{ id: 'news', subject: { nl: 'Hoi' }, text: { nl: 'Dag' } }],
  forms: [
    {
      formId: FORM,
      enabled: true,
      actions: [
        {
          id: 'n1',
          kind: 'notification',
          enabled: true,
          recipients: ['team@example.org'],
          when: { op: 'present', fieldId: 'naam' },
          template: { override: { text: { nl: 'Een\ntwee', de: 'Eins' } } },
        },
        {
          id: 'n2',
          kind: 'notification',
          enabled: false,
          recipients: ['b@example.org'],
          template: {},
        },
      ],
    },
    { formId: OTHER, enabled: false, actions: [] },
  ],
};
const lost = (
  values: Record<string, string>,
  recipients: string[] = [],
  formId = FORM,
  from = saved
) => {
  const data = new FormData();
  for (const [key, value] of Object.entries({ command: 'action', ...values })) data.set(key, value);
  for (const address of recipients) data.append('recipient', address);
  return !mailUntouched(data, from, formId);
};
const shown = {
  id: 'n1',
  enabled: 'on',
  'subject.nl': '',
  'text.nl': 'Een\r\ntwee',
  'when.mode': 'atom',
  'when.0.field': 'naam',
  'when.0.op': 'present',
  'sample.naam': 'Ada',
};

describe('leaving a notification', () => {
  it('asks nothing when it is as it was stored, whatever was tried', () => {
    expect(lost(shown, ['team@example.org', ''])).toBe(false);
    // Stored without any words of its own.
    expect(
      lost({ id: 'n2', 'subject.nl': '', 'text.nl': '', 'when.mode': '' }, ['b@example.org'])
    ).toBe(false);
  });
  it('asks after any change, also one that cannot be saved', () => {
    expect(lost({ ...shown, 'subject.nl': 'Nieuw' }, ['team@example.org'])).toBe(true);
    expect(lost(shown, ['team@example.org', 'c@example.org'])).toBe(true);
    expect(lost({ ...shown, 'when.mode': '' }, ['team@example.org'])).toBe(true);
    expect(lost({ ...shown, 'when.0.field': '' }, ['team@example.org'])).toBe(true);
    expect(lost({ ...shown, id: 'gone' }, ['team@example.org'])).toBe(true);
  });
  it('asks about a new one once something is typed in it', () => {
    const fresh = { id: '', enabled: 'on', 'subject.nl': '', 'text.nl': '', 'when.mode': '' };
    expect(lost(fresh, ['', ''])).toBe(false);
    expect(lost(fresh, ['a@example.org'])).toBe(true);
    expect(lost({ ...fresh, 'text.nl': 'Dag' }, [''])).toBe(true);
    expect(lost({ ...fresh, templateId: 'news' }, [''])).toBe(true);
  });
  it('holds for the other parts of the mail, also on a form nobody set up', () => {
    const nobody = '01900000-0000-7000-8000-000000000003';
    expect(lost({ command: 'mailSettings', enabled: 'on' }, [])).toBe(false);
    expect(lost({ command: 'mailSettings' }, [])).toBe(true);
    expect(lost({ command: 'mailSettings' }, [], nobody)).toBe(false);
  });
  const empty = { 'subject.nl': '', 'text.nl': '', templateId: '' };
  it.each(['confirmation', 'receipt'])('asks about a %s typed in with its box off', (command) => {
    expect(lost({ command, ...empty })).toBe(false);
    expect(lost({ command, ...empty, 'subject.nl': 'Welkom' })).toBe(true);
    expect(lost({ command, ...empty, 'text.nl': 'Dag' })).toBe(true);
    expect(lost({ command, ...empty, templateId: 'news' })).toBe(true);
    expect(lost({ command, ...empty, enabled: 'on' })).toBe(true);
  });
  it('compares a stored opt-in text and receipt with what is on the screen', () => {
    const template = { override: { text: { nl: 'Dag' } } };
    const from: FormMailSettings = {
      templates: saved.templates,
      forms: [
        {
          formId: FORM,
          enabled: true,
          confirmation: template,
          actions: [{ id: 'r', kind: 'receipt', enabled: true, recipients: [], template }],
        },
      ],
    };
    for (const command of ['confirmation', 'receipt']) {
      const same = { command, ...empty, enabled: 'on', 'text.nl': 'Dag' };
      const { enabled: _, ...off } = same;
      expect(lost(same, [], FORM, from)).toBe(false);
      expect(lost({ ...same, 'text.nl': 'Hallo' }, [], FORM, from)).toBe(true);
      expect(lost({ ...same, templateId: 'news' }, [], FORM, from)).toBe(true);
      expect(lost(off, [], FORM, from)).toBe(true);
    }
  });
  it('asks about a template once it differs, or a new one once something is typed', () => {
    const news = { command: 'template', id: 'news', 'subject.nl': 'Hoi', 'text.nl': 'Dag' };
    expect(lost(news)).toBe(false);
    expect(lost({ ...news, 'text.nl': 'Hallo' })).toBe(true);
    const fresh = { command: 'template', id: '', 'subject.nl': '', 'text.nl': '' };
    expect(lost(fresh)).toBe(false);
    expect(lost({ ...fresh, id: 'welkom' })).toBe(true);
    expect(lost({ ...fresh, 'text.nl': 'Dag' })).toBe(true);
  });
});
