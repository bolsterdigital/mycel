// One number on every surface (ADR 044 rule 1): a petition with a starting count, a
// withdrawn signature and an erased signer counts the same on the public card, the landing page,
// the overview, the admin's list, the dashboard and the MCP tool. Here because this package sees
// both core and the tool. A surface that starts counting for itself fails this test.
// The rules of the period are `packages/core/src/campaigns/result.test.ts`.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { expect, it } from 'vitest';
import {
  Invoker,
  SupporterEvent,
  buildRegistry,
  campaignStandings,
  ingest,
  landingCampaignOf,
  systemPrincipal,
  useCases,
} from '@mycel/core';
import { FakeClock, MemoryUnitOfWork, TENANT } from '@mycel/core/testing';
import { createMcpServer } from './index.js';

it('counts a campaign the same on card, landing page, overview, list, dashboard and tool', async () => {
  const clock = new FakeClock(new Date('2026-12-10T12:00:00Z'));
  const uow = new MemoryUnitOfWork({ clock });
  const invoker = new Invoker(buildRegistry(), uow);
  const admin = systemPrincipal(TENANT, 'test');

  const { id: campaignId, landingItemId } = await invoker.run(useCases.composeCampaign, admin, {
    kind: 'petition',
    title: { nl: 'Red het park' },
    defaultLocale: 'nl',
    locales: ['nl'],
    goal: { target: 500, milestones: [] },
  });
  const { item } = await invoker.run(useCases.getItem, admin, { itemId: landingItemId });
  await invoker.run(useCases.publishItem, admin, {
    itemId: item.id,
    revisionId: item.latestRevisionId,
    locale: 'nl',
  });
  const { updatedAt } = await invoker.run(useCases.getCampaign, admin, { campaignId });
  await invoker.run(useCases.updateCampaign, admin, {
    campaignId,
    baseUpdatedAt: updatedAt,
    startingCount: 100,
  });

  const names = ['anna', 'bram', 'cato', 'withdrawn', 'erased'];
  for (const [i, name] of names.entries()) {
    const ref = `01930000-0000-7000-8000-0000000000a${i}`;
    await uow.run(admin, (ctx) =>
      ingest(
        ctx,
        SupporterEvent.parse({
          schema: 'wings.supporter-event.v1',
          id: `one-number-${ref}`,
          type: 'petition.signed',
          email: `${name}@example.org`,
          occurred_at: `2026-12-0${i + 1}T10:00:00Z`,
          source: 'mycel',
          source_site: 'urn:mycel:test',
          source_ref: `submission:${ref}`,
          props: { campaign_id: campaignId },
        })
      )
    );
  }
  const idOf = async (name: string) =>
    (await invoker.run(useCases.getSupporter, admin, { email: `${name}@example.org` })).id;
  await invoker.run(useCases.withdrawParticipation, admin, {
    campaignId,
    supporterId: await idOf('withdrawn'),
  });
  await invoker.run(useCases.eraseSupporter, admin, { supporterId: await idOf('erased') });
  await uow.run(admin, (ctx) => ctx.erasures.apply());

  const server = createMcpServer(invoker, async () => admin);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const answer = await client.callTool({
    name: 'campaign.result.get',
    arguments: { campaignId },
  });
  const tool = JSON.parse((answer as { content: { text: string }[] }).content[0]!.text);

  const card = await invoker.run(useCases.getCampaignCard, admin, { campaignId, locale: 'nl' });
  const landing = await uow.run(admin, (ctx) => landingCampaignOf(ctx, landingItemId));
  const standing = await uow.run(admin, async (ctx) =>
    campaignStandings(ctx, [(await ctx.campaigns.get(campaignId))!])
  );
  const list = await invoker.run(useCases.listCampaigns, admin, {});
  const dashboard = await invoker.run(useCases.getSupporterActivity, admin, {});

  // Three signatures that count, one erased signer and the 100 it started from.
  expect({
    card: card.available && card.counter?.participants,
    landing: landing?.counter?.participants,
    overview: standing.get(landingItemId)?.counter?.participants,
    list: list.campaigns[0]?.participants,
    dashboard: dashboard.campaigns[0]?.total,
    tool: tool.participants,
  }).toEqual({ card: 104, landing: 104, overview: 104, list: 104, dashboard: 104, tool: 104 });

  // The period holds the three with a date; the other 101 are named as undated, not lost.
  expect(tool.course).toMatchObject({ participants: 3, undated: 101 });
  expect(dashboard.campaigns[0]?.participations).toBe(3);
});
