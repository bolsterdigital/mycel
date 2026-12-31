<!-- The bar of an item's edit screen (brief edit-screen § 4): the bar over every admin screen, with
     this item's part between its two ends: back to the list, the preview, Save and the main action.
     The actions are buttons of the edit form through `form=`, so the bar stands outside it, and
     outside <main>, whose first element is the screen's <h1>. The ends come from the shell
     (shell.ts); the sample in the catalogue has none. The locale switch stands where every screen
     has it, and saves first here.
     Where one row has no room for all of it the item's part becomes a row of its own, and only that
     row stays in view (item-bar.css). Rejected: a second bar under the first, which costs a line on
     every edit screen, and the page header of the other screens, which has the title twice.
     The save state stands apart from the publication state, as WordPress and Ghost keep "Saved"
     apart from "Published": what the server knows after a save or a refused one, and the screen's
     script with "Unsaved changes" and "Saving…" in between. The words share one grid cell, so a
     change of state never moves the Save button under a pointer, and a polite live line (not a
     second `status` role beside the screen's notice) reads them.
     `dock` holds the actions that must stay in reach on a phone: with the save state they become one
     line at the bottom of the window there (item-dock.css), and sit in the bar everywhere else. They
     are the same elements, fixed rather than repeated, so there is one Save, one live line and one
     publication trigger. Rejected: a second copy at the end of the form, which the save state, the
     shortcut and the drawer's focus return would each have to know about. -->
<script lang="ts">
  import './item-bar.css';
  import './item-dock.css';
  import type { Snippet } from 'svelte';
  import Badge from '../feedback/Badge.svelte';
  import Icon from '../Icon.svelte';
  import BarEnd from './BarEnd.svelte';
  import BarStart from './BarStart.svelte';
  import { getShell } from './shell.js';
  import { ui } from '../../../../i18n/index.js';

  let {
    back,
    locale,
    breadcrumbLabel,
    state,
    tone = 'neutral',
    sample = false,
    locales,
    save,
    actions,
    dock,
  }: {
    /** The list this item belongs to. */
    back: { href: string; label: string };
    locale: string;
    /** A contextual navigation name when another breadcrumb appears on the same page. */
    breadcrumbLabel?: string;
    /** The item's state in words ("Draft"), where no action in the bar names it already. */
    state?: string | undefined;
    tone?: 'neutral' | 'info' | 'success' | 'warning' | 'error';
    /** An example on another screen (the catalogue), which has the real bar already. */
    sample?: boolean;
    /**
     * The save state: what the server knows (`text`, empty when nothing happened yet) and the
     * words the script shows while the form has unsaved changes or is being saved.
     */
    save?: { text: string; unsaved: string; saving: string; refused?: boolean } | undefined;
    /** The content locale switch. */
    locales?: Snippet | undefined;
    actions?: Snippet;
    /** The actions that stay in reach at the bottom of a phone. */
    dock?: Snippet;
  } = $props();
  const t = $derived(ui(locale));
  const shell = getShell();
  const ends = $derived(!!shell && !sample);
</script>

<header class={['ui-item-bar', ends && 'admin-bar']}>
  {#if ends}<BarStart {locales} />{/if}
  <div class="ui-item-bar-middle">
    <nav class="ui-item-bar-breadcrumb" aria-label={breadcrumbLabel ?? t('admin.ui.breadcrumb')}>
      <a class="ui-item-bar-back" href={back.href}><Icon name="arrow-left" />{back.label}</a>
    </nav>
    {#if !ends}{@render locales?.()}{/if}
    {#if state}<Badge {tone}>{state}</Badge>{/if}
    <div class="ui-item-bar-tools">
      {#if actions}<div class="ui-actions end">{@render actions()}</div>{/if}
      {#if save || dock}
        <div class="ui-item-bar-dock">
          {#if save}
            <span
              class="ui-item-bar-save"
              data-save-state
              data-current={save.text ? 'done' : 'none'}
              data-refused={save.refused ? '' : undefined}
            >
              <span class="ui-item-bar-save-words" aria-hidden="true">
                <span data-state="unsaved">{save.unsaved}</span>
                <span data-state="saving">{save.saving}</span>
                <span data-state="done">{save.text}</span>
              </span>
              <span class="ui-visually-hidden" aria-live="polite" data-save-live>{save.text}</span>
            </span>
          {/if}
          {#if dock}<div class="ui-actions end">{@render dock()}</div>{/if}
        </div>
      {/if}
    </div>
  </div>
  {#if ends}<BarEnd />{/if}
</header>
