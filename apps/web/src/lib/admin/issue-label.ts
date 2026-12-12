// The words for a refused field in the content editor's publication panel (editor trial 2026-10-28, TODO #60):
// core reports a path (`title.en`, `blocks.2.props.text.nl`), the editor shows the label of the
// field it links to. Pure and client-safe, unlike lib/server; rejected: mapping in the server
// action, which would put copy keys for the same field in two places.

import type { UiKey } from '../../i18n/index.js';

/** Item fields by the head of a core path; `seo` and `featured` read one segment further. */
const FIELD_LABELS: Record<string, string> = {
  title: 'admin.content.field.title',
  lead: 'admin.content.field.lead',
  series: 'admin.content.field.series',
  'seo.title': 'admin.content.field.seoTitle',
  'seo.description': 'admin.content.field.seoDescription',
  'seo.imageId': 'admin.content.field.shareImage',
  heroImageId: 'admin.content.field.heroImage',
  heroAlt: 'admin.content.field.heroAlt',
  featuredImageId: 'admin.content.field.featuredImage',
  'featured.title': 'admin.content.field.featuredTitle',
  'featured.description': 'admin.content.field.featuredDescription',
  authorIds: 'admin.content.field.authors',
  sectionId: 'admin.content.field.section',
  access: 'admin.content.field.level',
  locales: 'admin.content.new.locales',
  at: 'admin.content.publication.at',
};

/**
 * An issue path as the label of the field it is about (editor trial 2026-10-28, TODO #60): the copy key of that
 * label, the locale it names and, inside a block, the block's position from 1. `null` for a path
 * the editor has no label for; the panel then shows the path itself.
 */
export function issueLabel(
  path: string,
  locales: readonly string[]
): { key: string; locale: string | null; block: number | null } | null {
  const parts = path.split('.');
  const locale = locales.includes(parts.at(-1) ?? '') ? parts.pop()! : null;
  if (parts[0] === 'blocks' && /^\d+$/.test(parts[1] ?? '')) {
    const field = [...parts.slice(2)].reverse().find((p) => !/^\d+$/.test(p) && p !== 'props');
    return field
      ? { key: `admin.block.field.${field}`, locale, block: Number(parts[1]) + 1 }
      : null;
  }
  const nested = parts[0] === 'seo' || parts[0] === 'featured';
  const key = FIELD_LABELS[nested ? parts.slice(0, 2).join('.') : (parts[0] ?? '')];
  return key ? { key, locale, block: null } : null;
}

/** The document fields a refused save can name (`documentFieldIssues`), with their label. */
export const DOC_FIELDS: Record<string, UiKey> = {
  canonical: 'admin.content.field.canonical',
  tags: 'admin.content.field.tags',
  level: 'admin.content.field.level',
  teaser: 'admin.content.field.teaser',
  teaserBlocks: 'admin.content.field.teaserBlocks',
  locales: 'admin.content.new.locales',
  correctionDate: 'admin.content.edit.correctionDate',
  slug: 'admin.content.slug',
  heroAlt: 'admin.content.field.heroAlt',
  series: 'admin.content.field.series',
  dossiers: 'admin.content.dossier.title',
};

/** The posted name of the article writer; its surface carries the same string as element id. */
export const WRITER_FIELD = 'articleEditor';

/**
 * The element id a refused field links to: a document field by its name, the writer by its
 * own surface, a block field as `b-<block id>-p-…` and the pending block as `b-new-p-…`.
 * Rejected: deriving the writer from the block rule, which read `articleEditor` as `b.<id>.…` and
 * produced `#b-ticleEditor`, a link to nothing.
 */
export function fieldAnchor(name: string, defaultLocale: string): string {
  if (name === 'locales') return `locale-${defaultLocale}`;
  if (name in DOC_FIELDS || name === WRITER_FIELD) return name;
  if (name.startsWith('new.')) return `b-new-${name.slice(4).replaceAll('.', '-')}`;
  return `b-${name.slice(2).replaceAll('.', '-')}`;
}
