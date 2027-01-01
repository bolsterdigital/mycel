// What the edit screen needs to show and choose the references of its blocks: the form choices
// and definitions (`forms/editor.ts`) and the campaigns (ADR 033 rule 4). A campaign card shows
// the campaign as the site would show it now in the screen's locale, or why it shows nothing, so
// the editor sees a draft or archived target before publishing the host. The choices are the
// site's own campaigns that are not archived, by their landing page's title; `campaign.list`
// reads under the site's RLS, so another tenant's campaign can never be offered. Rejected: the
// lookups inline in the edit route (it stands at its size ceiling) and offering archived
// campaigns (archiving removes a campaign from card selection, rule 9).
import {
  can,
  MAX_PAGE_SIZE,
  pick,
  useCases,
  type Block,
  type CampaignCard,
  type Principal,
} from '@mycel/core';
import { fill, ui } from '../../../i18n/index.js';
import { runtime } from '../runtime.js';
import { editorForms } from '../forms/editor.js';
import { textRestOf } from './content-blocks.js';

export async function editorCampaigns(
  principal: Principal,
  blocks: readonly Block[],
  locale: string,
  fallback: string
) {
  const { invoker } = runtime();
  const cards = new Map<string, CampaignCard>();
  for (const b of blocks)
    if (b.type === 'campaign-card' && !cards.has(b.props.campaignId))
      cards.set(
        b.props.campaignId,
        await invoker.run(useCases.getCampaignCard, principal, {
          campaignId: b.props.campaignId,
          locale,
        })
      );
  if (!can(principal, 'content:write')) return { cards, choices: null };
  const { campaigns } = await invoker.run(useCases.listCampaigns, principal, {
    limit: MAX_PAGE_SIZE,
  });
  return {
    cards,
    choices: campaigns.map((c) => ({
      id: c.id,
      label: (c.landing && pick(c.landing.title, locale, fallback)) || c.landing?.slug || c.id,
    })),
  };
}

/** The site's podcasts by name; one that is off says so, because its block then shows nothing. */
async function editorPodcasts(
  principal: Principal,
  locale: string,
  fallback: string,
  admin: string
) {
  const { podcasts } = await runtime().invoker.run(useCases.listPodcasts, principal, {
    limit: MAX_PAGE_SIZE,
  });
  const t = ui(admin);
  return podcasts.map(({ id, title, slug, enabled }) => {
    const name = pick(title, locale, fallback) || slug;
    return { id, label: enabled ? name : fill(t('admin.block.podcast.off'), { title: name }) };
  });
}

/** Forms and campaigns together, and the rest view of a text block that uses them. */
export async function editorReferences(
  principal: Principal,
  blocks: readonly Block[],
  locale: string,
  { defaultLocale: fallback }: { defaultLocale: string },
  /** The operator's language, for the words beside a name. */
  admin: string
) {
  const forms = await editorForms(principal, blocks, locale, fallback);
  const campaigns = await editorCampaigns(principal, blocks, locale, fallback);
  const videos =
    can(principal, 'media:read') && can(principal, 'content:write')
      ? (await runtime().invoker.run(useCases.listVideos, principal, {})).videos
          .filter((video) => video.state === 'ready')
          .map((video) => ({
            id: video.id,
            label: pick(video.metadata.title, locale, fallback) ?? video.id,
          }))
      : [];
  const podcastChoices = can(principal, 'content:write')
    ? await editorPodcasts(principal, locale, fallback, admin)
    : null;
  return {
    forms,
    campaigns,
    choices: { forms: forms.choices, campaigns: campaigns.choices, videos, podcastChoices },
    rest: (b: Block, prefix: string) =>
      textRestOf(b, locale, prefix, forms.definitions, fallback, campaigns.cards),
  };
}
