// Component tests of what a list screen is built from (admin-patterns.md, Page order): rendered
// with `svelte/server`, as the admin serves it, and checked for the semantics a screen relies on.
// The budget itself, the first row within 200 px and a row of at most 52 px, is measured in the
// browser (e2e/lib/content-admin/page-order.ts). A file of its own: ui.test.ts is at its ceiling
// (scripts/gates/file-size).
import { describe, expect, it } from 'vitest';
import { createRawSnippet, type Component } from 'svelte';
import { render } from 'svelte/server';
import { Breadcrumb, FilterBar, OverviewPage, PageHeader, RowSelect, Table } from '../index.js';

const text = (html: string) => createRawSnippet(() => ({ render: () => `<span>${html}</span>` }));
const html = <P extends Record<string, unknown>>(component: Component<P>, props: P) =>
  render(component as Component<Record<string, unknown>>, { props }).body.replace(
    /<!--[^]*?-->/g,
    ''
  );

describe('a table of work', () => {
  const props = {
    id: 'pages',
    caption: 'Pages',
    columns: [
      { key: 'title', label: 'Title' },
      { key: 'updated', label: 'Last saved', time: true },
    ],
    rows: text('rows'),
  };
  it('gives the boxes a column of their own, with "all" in its heading', () => {
    const out = html(Table, {
      ...props,
      select: { id: 'all', name: 'all', value: 'yes', form: 'bulk', label: 'All on this page' },
    });
    expect(out).toMatch(
      /<thead><tr><th scope="col" class="ui-table-select"><div class="ui-choice ui-row-select"><input type="checkbox" id="all" name="all" value="yes" form="bulk"\/?>/
    );
    // The words are for a screen reader; the label still covers the target.
    expect(out).toContain(
      '<label for="all"><span class="ui-visually-hidden">All on this page</span></label>'
    );
    expect(html(Table, props)).not.toContain('ui-table-select');
  });
  it('puts the count and the tools at the end of the first heading', () => {
    const out = html(Table, { ...props, count: '20 pages', tools: text('Columns') });
    const [first, second] = out.split('</th>');
    expect(first).toContain('class="ui-table-lead"');
    expect(first).toMatch(
      /Title\s*<span class="ui-table-tools"><span class="ui-table-count" id="pages-count" aria-hidden="true">20 pages<\/span>\s*<span>Columns<\/span><\/span>/
    );
    expect(second).not.toContain('ui-table-tools');
    // The eye reads the count beside the headings; a screen reader hears it with the region.
    expect(out).toMatch(
      /role="region" aria-labelledby="pages-caption" aria-describedby="pages-count"/
    );
    expect(html(Table, props)).not.toContain('aria-describedby');
    expect(html(Table, props)).not.toContain('ui-table-tools');
  });
  it('marks the heading of a moment', () => {
    expect(html(Table, props)).toMatch(/<th scope="col" class="time">Last saved\s*<\/th>/);
  });
  it('lets a row post what goes along with its box', () => {
    const out = html(RowSelect, {
      id: 'select-1',
      name: 'selected',
      value: '1',
      form: 'bulk',
      label: 'Select: About us',
      children: text('hidden fields'),
    });
    expect(out).toMatch(
      /<input type="checkbox" id="select-1" name="selected" value="1" form="bulk"/
    );
    expect(out).toContain('<span class="ui-visually-hidden">Select: About us</span>');
    expect(out).toContain('<span>hidden fields</span>');
  });
});

describe('FilterBar', () => {
  const props = { label: 'Filter pages', submit: 'Filter', children: text('fields') };
  it('is a search form that filters through the address and keeps the view', () => {
    const out = html(FilterBar, { ...props, keep: [['type', 'page']] as const });
    expect(out).toMatch(
      /^<form method="get" role="search" class="ui-filter-bar" aria-label="Filter pages">/
    );
    expect(out).toContain('<input type="hidden" name="type" value="page"');
    expect(out).toMatch(/<button class="ui-button secondary" type="submit">Filter<\/button>/);
    expect(out).not.toContain('<details');
    expect(out).not.toContain('class="ui-button link"');
  });
  it('folds the filters used less and opens them while one is on', () => {
    const more = (open: boolean) =>
      html(FilterBar, { ...props, more: { label: 'More filters', open, fields: text('dates') } });
    expect(more(false)).toMatch(
      /<details class="ui-fold surface ui-filter-more">.*<span>More filters/
    );
    expect(more(true)).toMatch(/<details open(="")? class="ui-fold surface ui-filter-more">/);
  });
  it('offers to clear only when the screen says a filter is on', () => {
    const out = html(FilterBar, {
      ...props,
      clear: { href: '?type=page', label: 'Clear filters' },
    });
    expect(out).toMatch(/<a class="ui-button link" href="\?type=page">Clear filters<\/a>/);
  });
});

describe('the path on the line of the title', () => {
  const items = [{ label: 'Otterdam', href: '/admin/otterdam' }, { label: 'Pages' }];
  it('ends at the title and does not draw it twice', () => {
    const out = html(PageHeader, { title: 'Pages', locale: 'en', breadcrumb: items });
    expect(out).toMatch(
      /<div class="ui-page-heading"><nav class="ui-breadcrumb lead" aria-label="Breadcrumb">/
    );
    expect(out).toContain(
      '<li class="ui-visually-hidden"><span aria-current="page">Pages</span></li>'
    );
    expect(out).toMatch(/<\/nav>\s*<h1 id="ui-page-title">Pages<\/h1>\s*<\/div>/);
  });
  it('keeps a last item that says something else than the title', () => {
    const out = html(Breadcrumb, { locale: 'en', items, before: 'About us' });
    expect(out).toContain('<li><span aria-current="page">Pages</span></li>');
  });
  it('stands alone as before without a title', () => {
    const out = html(Breadcrumb, { locale: 'en', items });
    expect(out).toMatch(/^<nav class="ui-breadcrumb" /);
    expect(out).not.toContain('ui-visually-hidden');
  });
});

describe('a list that starts with its work', () => {
  const props = { title: 'Supporters', locale: 'en', listTitle: 'Supporters' };
  it('puts what the list is behind an ⓘ beside the title of the screen', () => {
    const out = html(OverviewPage, { ...props, listInfo: 'Who signed up.' });
    // In the line of the title, described by it, and the words stay in the document.
    expect(out).toMatch(
      /<h1 id="ui-page-title">Supporters<\/h1>\s*<button type="button" class="ui-hint-toggle" popovertarget="ui-overview-info"[^>]*aria-describedby="ui-page-title"/
    );
    expect(out).toContain('<p class="ui-hint" id="ui-overview-info" popover="">Who signed up.</p>');
    expect(out.match(/ui-hint-toggle/g)).toHaveLength(1);
    expect(html(OverviewPage, props)).not.toContain('ui-hint-toggle');
  });
  it('keeps the ⓘ beside a list heading that shows, and hides one a tab already says', () => {
    const own = html(OverviewPage, { ...props, listTitle: 'Files', listInfo: 'Every upload.' });
    expect(own).toMatch(
      /<h2 id="ui-overview-title">Files<\/h2>\s*<button[^>]*aria-describedby="ui-overview-title"/
    );
    const tab = html(OverviewPage, {
      ...props,
      listTitle: 'Recurring',
      hideListTitle: true,
      listInfo: 'Who gives every month.',
    });
    expect(tab).toContain('<h2 id="ui-overview-title" class="ui-visually-hidden">Recurring</h2>');
    expect(tab).toMatch(/<\/h1>\s*<button[^>]*aria-describedby="ui-page-title"/);
  });
  it('puts what is not the work of the list under it', () => {
    const out = html(OverviewPage, { ...props, after: text('figures'), children: text('rows') });
    expect(out.indexOf('<span>figures</span>')).toBeGreaterThan(out.indexOf('</section>'));
    expect(out.indexOf('<span>figures</span>')).toBeLessThan(out.indexOf('</main>'));
  });
});
