<!-- Asking for a crop of one image, waiting for it and taking it or not. What is sent, and to whom,
     stands beside the button that sends it. A proposal stands next to the frames as they are now,
     drawn by the same rules as the site, because a sentence cannot tell whether a crop is right.
     "The whole image" is an answer like any other and gets its own words, not an error.
     Native forms and a refresh of its own while it waits, so it needs no script. -->
<script lang="ts">
  import { Actions, Button, Notice, PageHeader, Section } from '#lib/admin/ui/index.js';
  import { fill, ui, type UiKey } from '../../../i18n/index.js';
  import type { CropPage } from '../../server/admin/assist/crop-proposal.js';
  import FramePreviews from '../header-fields/FramePreviews.svelte';
  import { processorName } from './processor.js';

  let {
    title,
    subject,
    locale,
    base,
    back,
    crop,
    query = '',
    version,
    effect,
    problem,
  }: {
    title: string;
    /** Whose image it is, where the title does not say. */
    subject?: string | undefined;
    locale: string;
    base: string;
    back: { href: string; label: string };
    crop: CropPage;
    /** What the address of this page has beside the proposal. */
    query?: string;
    /** What acceptance is checked against: the revision or the stamp this page read. */
    version: string;
    /** What accepting does. */
    effect: string;
    problem?: UiKey | undefined;
  } = $props();

  const t = $derived(ui(locale));
  const outcome = $derived.by(() => {
    const whole = [crop.proposal?.narrow, crop.proposal?.wide].filter((f) => f?.mode === 'full');
    return t(
      whole.length === 0
        ? 'admin.assist.crop.cropped'
        : whole.length === 1
          ? 'admin.assist.crop.mixed'
          : 'admin.assist.crop.whole'
    );
  });
  const action = (name: string) => `?/${name}${query}`;
</script>

<svelte:head>
  <title>{title}</title>
  {#if crop.status === 'pending'}<meta http-equiv="refresh" content="3" />{/if}
</svelte:head>

{#snippet frames(placement: CropPage['proposal'] | undefined)}
  <div class="image-placement" data-layout={crop.layout}>
    <FramePreviews media={crop.media} {base} {locale} placement={placement ?? undefined} />
  </div>
{/snippet}

<main class="page admin crop-proposal">
  <p><a href={back.href}>{back.label}</a></p>
  <PageHeader {title} {locale} description={subject} />
  {#if problem}
    <Notice tone="error"><p>{t(problem)}</p></Notice>
  {:else if crop.status === 'stale'}
    <Notice tone="warning"><p>{t('admin.assist.stale')}</p></Notice>
  {:else if crop.status === 'failed'}
    <Notice tone="error"><p>{t('admin.assist.failed')}</p></Notice>
  {:else if crop.status === 'pending'}
    <Notice><p>{t('admin.assist.pending')}</p></Notice>
  {/if}

  {#if crop.proposal}
    <Section id="crop-proposal" title={t('admin.assist.crop.proposal')} intro={outcome} {locale}>
      {@render frames(crop.proposal)}
      <form method="post" action={action('accept')}>
        <input type="hidden" name="suggestionId" value={crop.suggestionId} />
        <input type="hidden" name="base" value={version} />
        <p>{effect}</p>
        <Actions stack>
          <Button>{t('admin.assist.crop.accept')}</Button>
          <Button variant="secondary" formaction={action('dismiss')}
            >{t('admin.assist.dismiss')}</Button
          >
        </Actions>
      </form>
    </Section>
  {/if}

  <Section id="crop-now" title={t('admin.assist.crop.now')} {locale}>
    {@render frames(crop.now)}
  </Section>

  {#if !crop.proposal && crop.status !== 'pending'}
    <form method="post" action={action('request')}>
      <input type="hidden" name="base" value={version} />
      <p>
        {fill(t('admin.assist.crop.sent'), { provider: processorName(t, crop.provider) })}
      </p>
      <Actions><Button>{t('admin.assist.request')}</Button></Actions>
    </form>
  {/if}
</main>

<style>
  .crop-proposal {
    max-inline-size: var(--read-width);
  }
  form {
    display: grid;
    gap: 0.75rem;
  }
  form p {
    margin: 0;
  }
</style>
