<!-- Notifications as rows: per row one sentence that links to where it is solved,
     "New" when it arrived after the member last read the list, and since when it asks. The
     notifications page and the dashboard card render the same rows from the same `attention.list`.
     "New" is a word in the row, not only a colour or a dot (WCAG 1.4.1). Rejected: a table (one
     fact per row, no columns to compare) and a dismiss button per row (a notification leaves by
     itself once the problem is solved; read state is one moment per member, brief § 2). -->
<script lang="ts">
  import type { AttentionItem } from '@mycel/core';
  import { formatWhen } from '../format.js';
  import { Badge, Row, Rows } from '../ui/index.js';
  import { ui } from '../../../i18n/index.js';
  import { attentionHref, attentionText } from './words.js';

  let {
    items,
    base,
    locale,
    timeZone,
    relative,
    rows = false,
  }: {
    items: readonly AttentionItem[];
    /** `/admin/<tenant>`. */
    base: string;
    locale: string;
    timeZone: string;
    relative: boolean;
    /** Framed rows, as the status page lists (`Rows`); without, the quiet rows of a widget. */
    rows?: boolean;
  } = $props();

  const t = $derived(ui(locale));
  // The admin renders on the server, so `now` is the moment of the request.
  const now = new Date();
</script>

{#snippet link(item: AttentionItem)}
  <a href={attentionHref(base, item)}>{attentionText(t, item)}</a>
{/snippet}
{#snippet isNew()}<Badge tone="info">{t('admin.attention.new')}</Badge>{/snippet}
{#snippet since(item: AttentionItem)}
  {@const at = formatWhen(item.since, { locale, zone: timeZone, now, relative })}
  <time datetime={at.iso} title={at.full}>{at.text}</time>
{/snippet}

{#if rows}
  <Rows>
    {#each items as item (item.key)}
      <Row data-attention={item.key} state={item.unread ? isNew : undefined}>
        {@render link(item)}
        {#snippet time()}{@render since(item)}{/snippet}
      </Row>
    {/each}
  </Rows>
{:else}
  <ul class="ui-attention-list">
    {#each items as item (item.key)}
      <li class="ui-attention-item" data-attention={item.key}>
        {@render link(item)}
        <span class="ui-attention-meta"
          >{#if item.unread}{@render isNew()}{/if}{@render since(item)}</span
        >
      </li>
    {/each}
  </ul>
{/if}
