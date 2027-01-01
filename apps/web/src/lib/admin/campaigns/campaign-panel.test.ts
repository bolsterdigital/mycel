// The window of a campaign as a member without publishing permission reads it: the clock on the
// wall in words, never the digits of the field, and a dash where there is no date.
import { expect, it } from 'vitest';
import { render } from 'svelte/server';
import type { CampaignPanel as Panel } from '../../server/admin/campaigns.js';
import CampaignPanel from './CampaignPanel.svelte';

const panel: Panel = {
  id: '01900000-0000-7000-8000-0000000000c1',
  kind: 'petition',
  state: 'draft',
  archived: false,
  participants: 0,
  raised: null,
  target: null,
  milestones: [],
  shownTarget: null,
  counterVisible: true,
  startingCount: 0,
  opensAt: '2027-01-04T09:00',
  closesAt: '',
  baseUpdatedAt: '2026-12-29T14:00:00.000Z',
  hasForm: true,
  canPublish: false,
  canWrite: true,
  showParticipants: false,
};

it.each([
  ['nl', /maandag 4 januari 2027 om 09:00/],
  ['en', /Monday,? 4 January 2027 at 09:00/],
])('says in %s when the campaign opens, with the weekday', (locale, opens) => {
  const { body } = render(CampaignPanel, {
    props: {
      panel,
      locale,
      action: '/admin/probe/campaigns/1',
      announce: '/',
      outcome: null,
      timeZone: null,
    },
  });
  expect(body).toMatch(opens);
  expect(body).toContain('–');
  expect(body).not.toContain('2027-01-04');
});
