// A site as a hoster's own software fills it with a key for that site: pages that lead to each
// other, a home page that leads to them from every kind of block, a petition, articles, a submenu
// and a zone above the footer. Placed through a caller of use cases by name, so the suite over the
// memory store (starter/hoster-filled.test.ts) and the one over HTTP and Postgres (packages/api)
// fill the same site. Our own examples are not this: they never lead to each other in a text.

/** Run the use case with this name, with the hoster's key, and answer its output. */
export type CallByName = (name: string, input: unknown) => Promise<unknown>;

type Saved = { item: { id: string }; revision: { id: string; document: Record<string, unknown> } };

/** Every page and article it makes; the archive of a newsletter is not among them. */
export const BUILT_SITE = {
  home: 'index',
  petition: 'teken',
  others: ['contact', 'eerste-bericht', 'over', 'tweede-bericht', 'voettekst'],
} as const;

const nl = <T>(value: T) => ({ nl: value });
/** A paragraph with a link in the middle, or without one. */
const text = (words: string, itemId?: string) => ({
  type: 'rich-text',
  version: 1,
  props: {
    content: nl({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: words },
            ...(itemId
              ? [{ type: 'text', text: 'hier', marks: [{ type: 'link', attrs: { itemId } }] }]
              : []),
          ],
        },
      ],
    }),
  },
});
const action = (itemId: string) => ({
  label: nl('Kijk'),
  target: { kind: 'item', itemId },
});
const line = (id: string, itemId: string) => ({
  id,
  kind: 'link',
  label: nl(id),
  target: { kind: 'content', itemId },
});

export async function buildSite(call: CallByName): Promise<{ petitionId: string }> {
  const document = (type: 'page' | 'article', title: string, blocks: unknown[]) => ({
    ...{ type, defaultLocale: 'nl', locales: ['nl'] },
    ...{ title: nl(title), blocks },
  });
  const publish = async ({ item, revision }: Saved) => {
    await call('content.item.publish', { itemId: item.id, revisionId: revision.id, locale: 'nl' });
    return item.id;
  };
  const place = async (
    slug: string,
    type: 'page' | 'article',
    blocks: unknown[],
    more: object = {}
  ) =>
    publish(
      (await call('content.item.create', {
        slug,
        document: { ...document(type, slug, blocks), ...more },
      })) as Saved
    );
  const save = async (itemId: string, blocks: unknown[]) => {
    const { revision } = (await call('content.item.get', { itemId })) as Saved;
    return publish(
      (await call('content.item.update', {
        itemId,
        baseRevisionId: revision.id,
        document: { ...revision.document, blocks },
      })) as Saved
    );
  };

  // Its archive page comes first of all, and is not what the site started with.
  await call('form.create', { kind: 'signup', name: nl('Nieuwsbrief') });
  const about = await place('over', 'page', [text('Wie we zijn')]);
  const petition = (await call('campaign.landing.create', {
    ...{ kind: 'petition', title: nl('Teken'), slug: BUILT_SITE.petition },
    ...{ defaultLocale: 'nl', locales: ['nl'], goal: null },
  })) as { id: string; landingItemId: string; updatedAt: string };
  await save(petition.landingItemId, [text('Wie zijn wij? Lees het ', about)]);
  await call('campaign.open', { campaignId: petition.id, baseUpdatedAt: petition.updatedAt });
  await save(about, [text('Wat we vragen staat ', petition.landingItemId)]);
  const contact = await place('contact', 'page', [text('Teken ook ', petition.landingItemId)]);
  const first = await place('eerste-bericht', 'article', [text('Meer over ons ', about)]);
  await place('tweede-bericht', 'article', [text('Het vorige staat ', first)]);
  const zone = await place('voettekst', 'page', [text('Teken nu ', petition.landingItemId)], {
    profile: 'zone',
  });
  await place(BUILT_SITE.home, 'page', [
    {
      ...{ type: 'hero', version: 1 },
      props: { title: nl('Red het park'), actions: [action(petition.landingItemId)] },
    },
    text('Wij wonen hier. Wie we zijn staat ', about),
    { type: 'cta', version: 4, props: { title: nl('Doe mee'), actions: [action(contact)] } },
    text('Het park is van iedereen.'),
    { type: 'heading', version: 1, props: { text: nl('Teken mee') } },
    { type: 'campaign-card', version: 1, props: { campaignId: petition.id } },
    { type: 'heading', version: 1, props: { text: nl('Nieuws') } },
    { type: 'overview', version: 1, props: { source: 'selection', pinned: [{ itemId: first }] } },
  ]);
  const { revisionId } = (await call('site.navigation.update', {
    baseRevisionId: null,
    document: {
      menus: [
        {
          ...{ id: 'main', name: 'Hoofdmenu' },
          nodes: [{ ...line('over', about), children: [line('contact', contact)] }],
        },
      ],
      placements: {
        ...{ main: { menuId: 'main', bar: ['over'] }, actions: null, footer: [], legal: null },
        prefooter: { itemId: zone },
      },
    },
  })) as { revisionId: string };
  await call('site.navigation.publish', { revisionId, locale: 'nl' });
  return { petitionId: petition.id };
}
