<!-- An offer for publication on one locale of the edit page: what stands, with the writer's note,
     and for a writer who cannot publish the note field that goes with "Offer for
     publication". The buttons stay in the status card's own action row (PublicationActions), so the
     offer follows the same layout rule as publishing, and hint and note come and go with the button.
     The note is posted with the page's one form, as `reviewNote.<locale>`. Rejected: the note in a
     fold beside the button, which hides the one thing a publisher reads first. -->
<script lang="ts">
  import { fill, ui } from '../../../i18n/index.js';
  import { Field, Notice, type offerOf } from '../ui/index.js';
  import { REVIEW_NOTE_MAX } from '@mycel/core';

  let {
    locale,
    target,
    review,
    offer,
  }: {
    /** The admin's language. */
    locale: string;
    /** The locale of the item this card is about. */
    target: string;
    review: { at: string; note: string | null } | null;
    /** Whether the member can offer this locale: it shows the hint and the note field. */
    offer: ReturnType<typeof offerOf>;
  } = $props();

  const t = $derived(ui(locale));
  const when = $derived(offer === 'typed' ? offer : undefined);
</script>

{#if review}
  <Notice tone="info" live={false}>
    <p>{fill(t('admin.content.review.offered'), { at: review.at })}</p>
    {#if review.note}<p>{t('admin.content.review.offeredNote')} {review.note}</p>{/if}
  </Notice>
{/if}
{#if offer}
  <p class="ui-hint" data-when={when}>{t('admin.content.review.hint')}</p>
  <div data-when={when}>
    <Field
      id="reviewNote.{target}"
      label={t('admin.content.review.note')}
      hint={t('admin.content.review.noteHint')}
      {locale}
    >
      {#snippet control(attributes)}
        <textarea name="reviewNote.{target}" maxlength={REVIEW_NOTE_MAX} rows="3" {...attributes}
        ></textarea>
      {/snippet}
    </Field>
  </div>
{/if}
