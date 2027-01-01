// The words for a refused field in the content editor's publication panel (editor trial 2026-10-28, TODO #60):
// core reports a path (`title.en`, `blocks.2.props.text.nl`), the editor shows the label of the
// field it links to, and of a gallery which photo it belongs to: its fields stand in that photo's
// dialog. Pure and client-safe, unlike lib/server; rejected: mapping in the server
// action, which would put copy keys for the same field in two places.

import { fill, isUiKey, type Ui, type UiKey } from '../../i18n/index.js';

/** Item fields by the head of a core path; `seo` and `featured` read one segment further. */
const FIELD_LABELS: Record<string, UiKey> = {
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
  sectionIds: 'admin.content.field.sections',
  podcast: 'admin.podcast.article',
  access: 'admin.content.field.level',
  locales: 'admin.content.new.locales',
  at: 'admin.content.publication.at',
};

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
  alsoSections: 'admin.content.field.alsoSections',
  podcastId: 'admin.podcast.article',
  eventRegistration: 'admin.content.event.registration',
  eventRegistrationUrl: 'admin.content.event.registrationUrl',
  eventRegistrationClosesAt: 'admin.content.event.registrationCloses',
};

const isPlace = (part: string | undefined) => /^\d+$/.test(part ?? '');

/** A path's own parts, without the locale it ends on; a caption's `mode` is no field of its own. */
function split(path: string, locales: readonly string[]) {
  const parts = path.replace(/\.mode$/, '').split('.');
  return { locale: locales.includes(parts.at(-1) ?? '') ? parts.pop() : undefined, parts };
}

/** The words of a block's field, `label` or `list` for all of a list, with its photo and locale. */
function blockWords(t: Ui, parts: readonly string[], locale: string | undefined, list = false) {
  const field = parts.findLast((p) => !isPlace(p) && p !== 'props');
  const key = `admin.block.${list ? 'list' : 'field'}.${field}`;
  const label = !field ? t('admin.block.title') : isUiKey(key) ? t(key) : field;
  const photo = parts[parts.indexOf('images') + 1];
  const words =
    parts.includes('images') && isPlace(photo)
      ? fill(t('admin.content.issue.photo'), { field: label, n: Number(photo) + 1 })
      : label;
  return locale ? `${words} (${locale})` : words;
}

/** A refused form field in words: a document field's label, a block field's, or a whole list's. */
export function fieldWords(t: Ui, name: string, locales: readonly string[], list = false): string {
  if (name in DOC_FIELDS) return t(DOC_FIELDS[name]!);
  const { parts, locale } = split(name.replace(/^(b\.[^.]+|new)\.[^.]+\.?/, ''), locales);
  return blockWords(t, parts.filter(Boolean), locale, list);
}

/**
 * An issue path in words (editor trial 2026-10-28, TODO #60): "Titel (en)", "Blok 3: Tekst (nl)", else the
 * path itself, for one the editor has no label for.
 */
export function issueWords(t: Ui, path: string, locales: readonly string[]): string {
  const { parts, locale } = split(path, locales);
  const [head = '', second] = parts;
  if (head === 'blocks' && isPlace(second))
    return parts.length > 2
      ? fill(t('admin.content.issue.block'), {
          n: Number(second) + 1,
          field: blockWords(t, parts.slice(2), locale),
        })
      : path;
  const key = FIELD_LABELS[head === 'seo' || head === 'featured' ? `${head}.${second}` : head];
  if (!key) return path;
  return locale ? `${t(key)} (${locale})` : t(key);
}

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
