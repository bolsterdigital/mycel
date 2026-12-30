<!-- The photos of a gallery in the catalogue: a new one, which asks one thing, and one with each
     word a tile can carry, with the fields and the library the editor gets. The photos are the
     site's own, because a tile asks for its thumbnail by id; a site without any shows two empty
     ones. A file of its own because the page is at its size limit. -->
<script lang="ts">
  import BlockFields from '#lib/admin/block-fields/BlockFields.svelte';
  import type { MediaChoice } from '#lib/admin/media-choice.js';
  import { ui } from '../../../../../i18n/index.js';

  let {
    photos,
    base,
    locale,
  }: {
    photos: readonly MediaChoice[];
    /** `/admin/<tenant>`. */
    base: string;
    locale: string;
  } = $props();

  const t = $derived(ui(locale));
  const words = $derived(t('admin.ui.catalogue.form.titleHint'));
  /** Described, not described, decorative, and refused for being both. */
  const states = $derived([
    { [`alt.${locale}`]: words },
    {},
    { decorative: 'on' },
    { [`alt.${locale}`]: words, decorative: 'on' },
  ]);
  const shown = $derived(photos.slice(0, states.length));
  const values = $derived(
    Object.fromEntries([
      ['ui-photos.p.images.rows', String(shown.length)],
      ...shown.flatMap((photo, i) =>
        Object.entries({ mediaId: photo.id, ...states[i] }).map(([key, value]) => [
          `ui-photos.p.images.${i}.${key}`,
          value,
        ])
      ),
    ])
  );
  const gallery = $derived({
    block: { type: 'gallery' as const, image: null },
    locales: [locale],
    media: photos,
    base,
    upload: true,
    locale,
  });
</script>

<section aria-labelledby="ui-photos">
  <h2 id="ui-photos">{t('admin.ui.catalogue.photos')}</h2>
  <!-- A GET form without action comes back to this page: the catalogue has no actions. -->
  <form method="get">
    <BlockFields
      {...gallery}
      idPrefix="ui-photos-new"
      prefix="ui-photos-new."
      values={{}}
      issues={[]}
    />
    <BlockFields
      {...gallery}
      idPrefix="ui-photos"
      prefix="ui-photos."
      {values}
      issues={[
        {
          name: `ui-photos.p.images.3.alt.${locale}`,
          copy: 'admin.block.issue.decorativeAlt',
        },
      ]}
    />
  </form>
</section>
