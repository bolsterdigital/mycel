// The chart block on the site (MY-324 PR B), beside the registry-driven conformance suite that
// snapshots every example: hostile text in every place a chart holds it, the block's id included,
// comes out escaped in the HTML and the Markdown, and the ids the figure links its parts with are
// reduced to [a-z0-9-]. A chart that does not pass the check renders nothing at all.

import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { Block, projectBlock } from '@mycel/core';
import Blocks from './Blocks.svelte';
import { renderMarkdown } from './markdown.js';
import { resolveDocument, type ResolveSource } from './resolve.js';

const EVIL = '"><script>alert(1)</script><x y="';
const none = async () => null;
const source: ResolveSource = { form: none, media: none, itemPath: none };

async function representations(block: Block) {
  const model = await resolveDocument(
    source,
    { locale: 'nl', title: 'Titel', blocks: [projectBlock(block, 'nl')] },
    { base: '', fallbackLocale: 'nl', path: '/pagina' }
  );
  const html = render(Blocks, { props: { model } }).body;
  const markdown = renderMarkdown(model, {
    canonicalUrl: 'https://probe.example/pagina',
    siteRoot: 'https://probe.example',
  });
  return { html, markdown };
}

const label = (nl: string) => ({ nl });
/**
 * A chart block as stored, not parsed: the block id grammar already refuses this text and the
 * props check an empty table, and the renderer must hold without either.
 */
const chart = (id: string, table: unknown) =>
  ({
    id,
    type: 'chart',
    version: 1,
    props: {
      chart: 'bars',
      title: label(EVIL),
      source: label(EVIL),
      note: label(EVIL),
      table,
      share: false,
    },
  }) as unknown as Block;

describe('the chart block', () => {
  it('escapes hostile text everywhere, the id included', async () => {
    const block = chart(EVIL, {
      columns: [label(EVIL), label(EVIL)],
      rows: [
        [label(EVIL), 3],
        [label(`${EVIL}2`), 4],
      ],
    });
    const { html, markdown } = await representations(block);
    expect(html).toContain('class="block chart"');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<x ');
    expect(html).not.toMatch(/\sstyle=/);
    // The wrapper's id is Svelte's attribute, escaped; the core writes the figure's ids as strings.
    const figure = html.slice(html.indexOf('<figure'));
    expect(figure).toContain('aria-labelledby="chart-block-script-alert-1-script-x-y"');
    for (const [, ids] of figure.matchAll(/\s(?:id|aria-labelledby|aria-describedby)="([^"]*)"/g))
      expect(ids).toMatch(/^[a-z0-9 -]+$/);
    expect(markdown).not.toMatch(/(^|[^\\])<script/);
    expect(markdown).toContain('| 3 |');
  });

  it('renders nothing for a table the check refuses', async () => {
    // A revision a newer build wrote may hold what this one cannot draw.
    const block = chart('c', { columns: [label('Kant'), label('Uren')], rows: [] });
    const { html, markdown } = await representations(block);
    expect(html).not.toContain('chart');
    expect(markdown).not.toContain('Kant');
  });
});
