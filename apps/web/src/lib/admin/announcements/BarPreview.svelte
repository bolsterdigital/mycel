<!-- The announcement bar above its form as visitors would get it, in the site's own colours and
     type: on a wide screen and on a phone, because the two are laid out differently and a text
     that fits the one can make the other tall. Each is the preview route in a frame, so the
     admin's styles do not reach it (preview/form does the same).
     The frames show what the form was rendered with; `announcement-preview.js` makes them follow
     the typing. The wide one has the width of the workspace and is left out where that is
     narrower than the bar's own one-row layout, which it would then not show.
     Rejected: the bar on top of a page of the site (which page, and the bar is one line of it) and
     one frame with a choice of width (a phone's height is what the text limit is about, so it
     should be in sight while typing). -->
<script lang="ts">
  import AdminScript from '#lib/admin/trusted/AdminScript.svelte';
  import { Section } from '#lib/admin/ui/index.js';
  import { ui } from '../../../i18n/index.js';

  let {
    tenant,
    bar,
    contentLocale,
    values,
    locale,
  }: {
    tenant: string;
    /** The stored bar the fields are a change of. */
    bar: string | null;
    /** The language of the bar. */
    contentLocale: string;
    /** The fields of the form, by name. */
    values: Readonly<Record<string, string>>;
    /** The language of the admin. */
    locale: string;
  } = $props();
  const t = $derived(ui(locale));
  const route = $derived(
    `/admin/${tenant}/preview/announcement?${new URLSearchParams({
      locale: contentLocale,
      ...(bar ? { id: bar } : {}),
    })}`
  );
  const filled = $derived(new URLSearchParams(Object.entries(values).filter(([, v]) => v.trim())));
  const src = $derived(filled.size ? `${route}&${filled}` : route);
</script>

<Section id="bar-preview" title={t('admin.announcement.preview')} {locale}>
  <div class="frames">
    {#each ['wide', 'phone'] as const as screen (screen)}
      <figure class={screen}>
        <figcaption class="ui-hint">{t(`admin.announcement.preview.${screen}`)}</figcaption>
        <iframe {src} data-bar-preview={route} title={t(`admin.announcement.preview.${screen}`)}
        ></iframe>
      </figure>
    {/each}
  </div>
</Section>
<AdminScript src="/_admin/announcement-preview.js" />

<style>
  .frames {
    container-type: inline-size;
    display: grid;
    gap: var(--space-2);
  }
  figure {
    display: grid;
    gap: var(--space-0);
    min-inline-size: 0;
    margin: 0;
  }
  /* As tall as the bar with the script; without it a tall bar scrolls in here. */
  iframe {
    inline-size: 100%;
    block-size: 5rem;
    border: var(--border-width) solid var(--color-border);
    border-radius: var(--radius);
  }
  /* A phone's width in px and not in rem: larger text in the admin makes no phone wider. */
  .phone {
    max-inline-size: 390px;
  }
  .phone > iframe {
    block-size: 8.5rem;
  }
  /* The bar takes one row from 48rem (chrome/announcement.css). */
  @container (inline-size < 48.5rem) {
    .wide {
      display: none;
    }
  }
</style>
