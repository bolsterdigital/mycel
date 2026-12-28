<!-- The bar on top of an item's edit screen (brief edit-screen § 4): back to the list, the one
     <h1>, the item's state in words and its actions (save, preview, the main action). It replaces
     the page header there, so the actions sit in one place on every item. The actions are buttons
     of the edit form through `form=`, so the bar may stand outside it. Without a script it is an
     ordinary bar on top; the edit-screen script of #66 PR 6 may make it stick. The actions wrap
     as whole buttons (skill ui-action-layout). The locale switch (#66 PR 4) stands with the
     state, as it says which version the state is of. Rejected: the breadcrumb and page header of
     the other screens, which put the title twice and the actions under a line of ids.
     The save state (#66 PR 6) stands apart from the publication state, as WordPress and Ghost
     keep "Saved" apart from "Published": what the server knows after a save or a refused one,
     and the screen's script with "Unsaved changes" and "Saving…" in between. The words share
     one grid cell, so a change of state never moves the Save button under a pointer, and a
     polite live line (not a second `status` role beside the screen's notice) reads them.
     `dock` (#160) holds the actions that must stay in reach where the bar itself scrolls away:
     with the save state they become one line at the bottom of the window there (item-dock.css),
     and sit in the bar everywhere else. They are the same elements, fixed rather than repeated,
     so there is one Save, one live line and one publication trigger. Rejected: a second copy at
     the end of the form, which the save state, the shortcut and the drawer's focus return would
     each have to know about. -->
<script lang="ts">
  import './item-dock.css';
  import type { Snippet } from 'svelte';
  import Badge from '../feedback/Badge.svelte';
  import Icon from '../Icon.svelte';
  import { ui } from '../../../../i18n/index.js';

  let {
    back,
    title,
    compact = false,
    locale,
    breadcrumbLabel,
    state,
    stateDetail,
    stateHref,
    tone = 'neutral',
    level = 1,
    locales,
    save,
    actions,
    dock,
  }: {
    /** The list this item belongs to. */
    back: { href: string; label: string };
    title: string;
    compact?: boolean;
    locale: string;
    /** A contextual navigation name when another breadcrumb appears on the same page. */
    breadcrumbLabel?: string;
    /** The item's state in words ("Concept", "Gepubliceerd, sindsdien gewijzigd"). */
    state?: string | undefined;
    /** The complete publication wording, still available at the compact status link. */
    stateDetail?: string | undefined;
    /** Where the state is explained and acted on (the status card), one tap from the bar. */
    stateHref?: string | undefined;
    tone?: 'neutral' | 'info' | 'success' | 'warning' | 'error';
    /** 1 on the edit screen; lower only where the bar is shown as a sample (the catalogue). */
    level?: 1 | 2 | 3;
    /**
     * The save state: what the server knows (`text`, empty when nothing happened yet) and the
     * words the script shows while the form has unsaved changes or is being saved.
     */
    save?: { text: string; unsaved: string; saving: string; refused?: boolean } | undefined;
    /** The content locale switch, after the state. */
    locales?: Snippet;
    actions?: Snippet;
    /** The actions that stay in reach at the bottom of a window where the bar scrolls away. */
    dock?: Snippet;
  } = $props();
  const t = $derived(ui(locale));
</script>

{#snippet saveState()}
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
{/snippet}
<header class="ui-item-bar" class:compact>
  <nav class="ui-item-bar-breadcrumb" aria-label={breadcrumbLabel ?? t('admin.ui.breadcrumb')}>
    <a class="ui-item-bar-back" href={back.href}><Icon name="arrow-left" />{back.label}</a>
  </nav>
  <div class="ui-item-bar-main">
    <div class="ui-item-bar-where">
      <svelte:element
        this={`h${level}`}
        class={compact ? 'ui-visually-hidden' : 'ui-item-bar-title'}>{title}</svelte:element
      >
      <div class="ui-item-bar-context">
        {#if compact && locales}{@render locales()}{/if}
        {#if state && stateHref}<a class="ui-item-bar-state" href={stateHref} title={stateDetail}
            ><Badge {tone}>{state}</Badge></a
          >{:else if state}<Badge {tone}>{state}</Badge>{/if}
        {#if !compact && locales}{@render locales()}{/if}
        {#if compact && !dock}{@render saveState()}{/if}
      </div>
    </div>
    {#if dock}
      <div class="ui-item-bar-tools docked">
        {#if actions}<div class="ui-actions end">{@render actions()}</div>{/if}
        <div class="ui-item-bar-dock">
          {@render saveState()}
          <div class="ui-actions end">{@render dock()}</div>
        </div>
      </div>
    {:else}
      <div class="ui-item-bar-tools">
        {#if !compact}{@render saveState()}{/if}
        {#if actions}
          <div class="ui-actions-host">
            <div class="ui-actions end">{@render actions()}</div>
          </div>
        {/if}
      </div>
    {/if}
  </div>
</header>
