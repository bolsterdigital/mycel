<!-- The head of a list page of the site: title, description, canonical, languages, feeds and what a
     share shows. Rejected: a copy per route, in which the next tag is forgotten once. -->
<script lang="ts">
  let {
    title,
    description,
    head,
    feeds = [],
    image = null,
  }: {
    title: string;
    description: string;
    head: {
      canonical: string;
      alternates: readonly { hreflang: string; href: string }[];
      share: { locale: string; alternates: readonly string[] };
    };
    feeds?: readonly { type: string; href: string; title: string }[];
    /** An absolute address of a square picture, as a WebP variant; null without one. */
    image?: string | null;
  } = $props();
</script>

<svelte:head>
  <title>{title}</title>
  <meta name="description" content={description} />
  <link rel="canonical" href={head.canonical} />
  {#each head.alternates as alternate (alternate.hreflang)}
    <link rel="alternate" hreflang={alternate.hreflang} href={alternate.href} />
  {/each}
  {#each feeds as feed (feed.href)}
    <link rel="alternate" type={feed.type} href={feed.href} title={feed.title} />
  {/each}
  <meta property="og:type" content="website" />
  <meta property="og:locale" content={head.share.locale} />
  {#each head.share.alternates as locale (locale)}
    <meta property="og:locale:alternate" content={locale} />
  {/each}
  <meta property="og:title" content={title} />
  <meta property="og:description" content={description} />
  <meta property="og:url" content={head.canonical} />
  {#if image}
    <meta property="og:image" content={image} />
    <meta property="og:image:type" content="image/webp" />
    <meta name="twitter:card" content="summary" />
  {/if}
</svelte:head>
