// The list of announcement bars, rendered as the admin serves it: who gets a link to the form of a
// bar and which step each row offers. The sentences in it are `lib/admin/announcements/words.test.ts`;
// taking the steps, axe and the narrow layout are `e2e/lib/announcement/admin.ts`.
import type { AnnouncementStanding } from '@mycel/core';
import type { Component } from 'svelte';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Page from './+page.svelte';

const List = Page as unknown as Component<{ data: object; form: object | null }>;
const bar = (id: string, state: AnnouncementStanding['state'], more: object = {}) => ({
  id,
  version: 3,
  standing: { state, text: 'x', startsAt: null, endsAt: null, follows: null, turns: [] },
  address: false,
  leadsTo: 'Over ons (/over)',
  text: `Bar ${id}`,
  canEdit: true,
  ...more,
});
const data = {
  locale: 'en',
  timeZone: 'Europe/Amsterdam',
  dateFormat: 'relative',
  tenant: { slug: 'probe', name: 'Probe' },
  bars: [bar('a', 'showing'), bar('b', 'draft'), bar('c', 'over')],
  canCreate: true,
  canPublish: true,
};
const html = (more: object = {}, form: object | null = null) =>
  render(List, { props: { data: { ...data, ...more }, form } }).body.replace(/<!--[^]*?-->/g, '');
const rows = (body: string) => body.split('<tbody')[1]!.split('</tr>').slice(0, -1);

describe('the list of announcement bars', () => {
  it('offers one step per row: on for a draft, off for one that is on, none when it is over', () => {
    const [showing, draft, over] = rows(html());
    expect(showing).toContain('formaction="?/unpublish"');
    expect(showing).toContain('aria-label="Take off the site: Bar a"');
    expect(draft).toContain('formaction="?/publish"');
    // The step names the bar and the version it was shown, so a stale list changes nothing.
    expect(draft).toMatch(/name="id" value="b"[^]*name="version" value="3"/);
    expect(over).not.toContain('formaction');
  });

  it('links a bar to its form for who may change it, and offers no step without that right', () => {
    const locked = bar('a', 'showing', { canEdit: false });
    const body = html({ bars: [locked, bar('b', 'draft')], canPublish: false });
    const [showing, draft] = rows(body);
    expect(showing).toContain('Bar a');
    expect(showing).not.toContain('<a ');
    expect(draft).toContain('href="/admin/probe/announcements/b"');
    expect(body).not.toContain('formaction');
  });

  it('starts empty with what a bar is for, and the button for who may make one', () => {
    const body = html({ bars: [] });
    expect(body).toContain('No bar yet');
    expect(body.match(/href="\/admin\/probe\/announcements\/new"/g)).toHaveLength(1);
    expect(html({ bars: [], canCreate: false })).not.toContain('/announcements/new');
  });
});
