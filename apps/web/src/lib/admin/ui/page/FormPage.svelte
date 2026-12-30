<!-- The form pattern (brief #56 § B) for a new item or block: one narrow column, the fields in
     groups in a white card, and save and cancel always in the same place, at the end of the form, save first. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import Actions from '../display/Actions.svelte';
  import Button from '../display/Button.svelte';
  import PageHeader from './PageHeader.svelte';

  type Crumb = { label: string; href?: string | undefined };

  let {
    title,
    locale,
    breadcrumb,
    description,
    notices,
    actions,
    lead,
    action,
    enctype,
    submit,
    cancel,
    children,
    after,
  }: {
    title: string;
    locale: string;
    breadcrumb?: readonly Crumb[] | undefined;
    description?: string | undefined;
    notices?: Snippet;
    /** Beside the title, as on every admin screen: a link out, never the form's own submit. */
    actions?: Snippet;
    /** What the page shows before its form (the account and sites of the profile, #101). */
    lead?: Snippet;
    /** The form action; the page itself when absent. */
    action?: string | undefined;
    enctype?: 'multipart/form-data' | undefined;
    submit: string;
    cancel?: { href: string; label: string } | undefined;
    children: Snippet;
    /** What the page shows after its form, still inside `main` (a paid tier's members). */
    after?: Snippet;
  } = $props();
</script>

<main class="page admin ui-form-page">
  <PageHeader {title} {locale} {breadcrumb} {description} {actions} />
  {#if notices}{@render notices()}{/if}
  {#if lead}{@render lead()}{/if}
  <form method="post" {action} {enctype} class="ui-form-card">
    <div class="ui-fields">{@render children()}</div>
    <Actions stack>
      <Button>{submit}</Button>
      {#if cancel}<Button variant="link" href={cancel.href}>{cancel.label}</Button>{/if}
    </Actions>
  </form>
  {#if after}{@render after()}{/if}
</main>
