// The player of an episode for other sites (ADR 046, second amendment): what it shows, that it holds
// nothing a page around it could abuse, what stays in the frame after a withdrawal, and that no
// other code of the app opens framing to the world. Which episodes have one is core's
// `podcast.test.ts`; a real frame on another origin is `e2e/lib/podcast/embed.ts`.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_ACCESS,
  Invoker,
  buildRegistry,
  bytesToBase64,
  systemPrincipal,
  useCases,
} from '@mycel/core';
import { MemoryUnitOfWork, silentMp3 } from '@mycel/core/testing';
import { serveEpisodeEmbed } from './embed.js';

const TENANT = '01900000-0000-7000-8000-00000000aaaa';
const OTHER = '01900000-0000-7000-8000-00000000bbbb';

describe('the player of an episode on another site', () => {
  const uow = new MemoryUnitOfWork();
  const invoker = new Invoker(buildRegistry(), uow);
  const admin = systemPrincipal(TENANT, 'test');
  let itemId: string;

  const ask = (id = itemId, tenant = TENANT, locale = 'nl') =>
    serveEpisodeEmbed(
      { uow },
      { id: tenant, ...DEFAULT_ACCESS },
      { itemId: id, locale },
      { path: (path) => `/site${path}`, defaultLocale: 'nl' }
    );

  beforeAll(async () => {
    const podcast = await invoker.run(useCases.createPodcast, admin, {
      slug: 'show',
      title: { nl: 'Show & zo' },
      category: 'News',
    });
    await invoker.run(useCases.publishPodcast, admin, {
      podcastId: podcast.id,
      baseUpdatedAt: podcast.updatedAt,
    });
    const sound = silentMp3(400);
    const { id: audioId } = await invoker.run(useCases.createEpisodeAudio, admin, {
      filename: 'aflevering.mp3',
      bytes: sound.length,
    });
    await invoker.run(useCases.uploadEpisodeAudio, admin, {
      id: audioId,
      index: 0,
      bytes: bytesToBase64(sound),
    });
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug: 'een',
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Een <b>"titel"</b>' },
        podcast: { kind: 'episode', podcastId: podcast.id, audioId },
        blocks: [],
      },
    });
    itemId = item.id;
    await invoker.run(useCases.publishItem, admin, {
      itemId,
      revisionId: revision.id,
      locale: 'nl',
    });
  });

  it('shows the episode with the audio of the feed, for any site to frame', async () => {
    const response = await ask();
    expect([response.status, response.headers.get('cache-control')]).toEqual([
      200,
      'public, no-cache',
    ]);
    const policy = response.headers.get('content-security-policy')!;
    expect(policy).toContain('frame-ancestors *');
    expect(policy).toContain("default-src 'none'");
    expect(policy).not.toContain('script-src');
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
    expect(response.headers.get('set-cookie')).toBeNull();
    const html = await response.text();
    expect(html).toContain('Show &amp; zo');
    expect(html).toMatch(
      /<a href="\/site\/articles\/een" target="_blank" rel="noopener">Een &lt;b/
    );
    expect(html).toContain(`src="/site/_podcast/${itemId}/nl/episode.mp3"`);
    expect(html).toContain('preload="none"');
    expect(html).not.toMatch(/<b>|<script|<form|autoplay|sig=/);
  });

  it('says one sentence, still in the frame, once the feed no longer names it', async () => {
    const never = await (await ask('01900000-0000-7000-8000-0000000000ff')).text();
    await invoker.run(useCases.unpublishItem, admin, { itemId, locale: 'nl' });
    for (const response of [await ask(), await ask(itemId, OTHER), await ask('geen-id')]) {
      expect([response.status, response.headers.get('cache-control')]).toEqual([404, 'no-store']);
      expect(response.headers.get('content-security-policy')).toContain('frame-ancestors *');
      expect(response.headers.get('etag')).toBeNull();
      // The same words as for an episode that never was: no title, no show, no address.
      expect(await response.text()).toBe(never);
    }
    expect(never).toContain('Deze aflevering is nu niet af te spelen.');
  });
});

it('is the only code that lets every site frame a page', () => {
  const src = join(import.meta.dirname, '../../../../');
  const open = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
    (file) =>
      /\.(ts|svelte)$/.test(file) &&
      !file.endsWith('.test.ts') &&
      /frame-ancestors[ '":,[]*\*/.test(readFileSync(join(src, file), 'utf8'))
  );
  // The header module only says in words that this one exists.
  expect(open.map((file) => file.replaceAll('\\', '/'))).toEqual([
    'lib/server/public/podcast/embed.ts',
  ]);
});
