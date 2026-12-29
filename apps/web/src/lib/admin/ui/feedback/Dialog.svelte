<!-- A modal dialog that needs no script: the trigger and the close button are native invoker
     buttons (`commandfor`/`command`), the browser traps focus, closes on Escape and returns focus
     to the trigger; `closedby="any"` also closes it on a click outside, unless it holds fields
     (`stay`): a slip beside it would take what was typed out of sight. `wide` is the lightbox
     size. `foot` stays in view under a body that scrolls (dialog.css). Without `trigger` the
     button stands elsewhere, with `commandfor` and `command="show-modal"`: a table row draws its
     actions twice (RowActions), its dialog only once. Rejected: a `:target` overlay (no focus
     trap, the URL changes) and a script that calls showModal() (the admin ships no client
     JavaScript). -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { ui } from '../../../../i18n/index.js';
  import './dialog.css';

  let {
    id,
    title,
    trigger,
    locale,
    variant = 'secondary',
    wide = false,
    stay = false,
    foot,
    children,
  }: {
    id: string;
    title: string;
    /** The label of the button that opens the dialog; none when that button stands elsewhere. */
    trigger?: string | undefined;
    locale: string;
    variant?: 'primary' | 'secondary' | 'link';
    wide?: boolean;
    /** A click outside leaves it open; Escape and its buttons close it. */
    stay?: boolean;
    /** What closes or goes on, always in view: whole buttons, the last thing in the dialog. */
    foot?: Snippet;
    children: Snippet;
  } = $props();

  const t = $derived(ui(locale));
</script>

{#if trigger}
  <button class="ui-button {variant}" type="button" commandfor={id} command="show-modal"
    >{trigger}</button
  >
{/if}
<dialog
  class={['ui-dialog', wide && 'wide']}
  {id}
  aria-labelledby="{id}-title"
  closedby={stay ? 'closerequest' : 'any'}
>
  <div class="ui-dialog-head">
    <h2 id="{id}-title">{title}</h2>
    <button class="ui-button secondary" type="button" commandfor={id} command="close"
      >{t('admin.ui.close')}</button
    >
  </div>
  <div class="ui-dialog-body">{@render children()}</div>
  {#if foot}<div class="ui-dialog-foot">{@render foot()}</div>{/if}
</dialog>
