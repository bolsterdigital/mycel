<!-- What changed between two revisions, for reading: a heading per field or block and under it the
     text with what went struck out and what came marked, in one line of text that wraps like any
     other. <del> and <ins> carry the meaning; because most screen readers pass over them in
     silence, each one also says in hidden words what it is. Line and ground differ as well as
     colour (WCAG 1.4.1). Rejected: two columns of before and after, which make the reader look for
     the difference and do not fit 320 px. -->
<script lang="ts">
  import type { BlockType } from '@mycel/core';
  import { fill, ui, type UiKey } from '../../../i18n/index.js';

  type Row = {
    path: string;
    label: UiKey;
    params: Record<string, string>;
    blockType?: BlockType;
    kind: 'words' | 'markup' | 'setting' | 'order';
    passages: { kind: 'same' | 'removed' | 'added'; text: string }[][];
  };
  let { rows, locale }: { rows: readonly Row[]; locale: string } = $props();

  const t = $derived(ui(locale));
  const nameOf = (r: Row) => {
    const type = r.blockType ? t(`admin.block.type.${r.blockType}` as const) : '';
    const label = fill(t(r.label), { ...r.params, type });
    return r.params['locale'] ? `${label} (${r.params['locale']})` : label;
  };
</script>

{#if rows.length === 0}
  <p>{t('admin.content.diff.none')}</p>
{:else}
  <ul class="revision-changes">
    {#each rows as r (r.path)}
      <li>
        <h3>{nameOf(r)}</h3>
        {#if r.kind !== 'words'}<p>{t(`admin.content.revisions.kind.${r.kind}` as const)}</p>{/if}
        {#each r.passages as passage, i (i)}
          <p class="passage">
            {#each passage as s, j (j)}
              {#if s.kind === 'removed'}<del
                  ><span class="ui-visually-hidden"
                    >{t('admin.content.revisions.removed')}
                  </span>{s.text}</del
                >{:else if s.kind === 'added'}<ins
                  ><span class="ui-visually-hidden"
                    >{t('admin.content.revisions.added')}
                  </span>{s.text}</ins
                >{:else}<span>{s.text}</span>{/if}{' '}
            {/each}
          </p>
        {/each}
      </li>
    {/each}
  </ul>
{/if}

<style>
  .revision-changes {
    display: grid;
    gap: var(--space-2);
    max-width: var(--measure);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  h3 {
    margin: 0;
    font-size: var(--step-0);
  }
  p {
    margin: var(--space-0) 0 0;
    overflow-wrap: anywhere;
  }
  .passage > * {
    white-space: pre-line;
  }
  del,
  ins {
    padding-inline: 0.125em;
    border-radius: var(--radius);
    box-decoration-break: clone;
  }
  del {
    background: var(--status-error-bg);
    color: var(--status-error-fg);
  }
  ins {
    background: var(--status-success-bg);
    color: var(--status-success-fg);
  }
</style>
