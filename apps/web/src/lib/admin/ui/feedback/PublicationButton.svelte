<!-- The edit bar's button to the publication panel. Its words and weight follow what is left to
     publish: a filled action while there is something, a quiet grey button naming the state once
     everything is online or planned. It opens the panel in every state, since taking offline and
     scheduling are there too.
     The server knows what is saved. That someone typed only the screen's script knows, and it says
     so on the form (`data-has-unsaved`); the words for both stand in one grid cell, so the button
     keeps its place and size while someone types, and the hidden words are hidden from everyone.
     Rejected: a disabled "Publish" (it does not say why, and closes the panel to what is online),
     and words written by the script (these rules a second time, outside the catalogs). -->
<script lang="ts">
  import './publication-button.css';
  import Button from '../display/Button.svelte';
  import { ui } from '../../../../i18n/index.js';

  let {
    panel,
    locale,
    state,
  }: {
    /** The id of the `PublicationDrawer` this opens; its heading describes the button. */
    panel: string;
    locale: string;
    /** The language being edited; none while the item has no version in it. */
    state:
      | { live: unknown; changes: boolean; pin: { revision: { latest: boolean } } | null }
      | undefined;
  } = $props();
  const t = $derived(ui(locale));
  const publish = $derived(
    state?.live
      ? 'admin.content.action.openPublicationChanges'
      : 'admin.content.action.openPublication'
  );
  /** The state to name while nothing is left to do, until someone types. */
  const settled = $derived(
    state?.live && !state.changes
      ? 'admin.content.state.short.live'
      : state?.pin?.revision.latest
        ? 'admin.content.state.short.pinned'
        : null
  );
</script>

<Button
  href="#{panel}"
  class="ui-publication-button"
  data-settled={state ? settled && 'saved' : 'always'}
  aria-describedby="{panel}-heading"
>
  {#if !state}{t('admin.content.publication.title')}{:else if settled}
    <span class="ui-publication-words"
      ><span data-when="saved">{t(settled)}</span><span data-when="typed">{t(publish)}</span></span
    >
  {:else}{t(publish)}{/if}
</Button>
