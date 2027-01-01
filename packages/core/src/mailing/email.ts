import { archiveSlugs, itemArchiveSlugs } from './archive.js';
// An item as a newsletter e-mail (ADR 010 rule 6, ADR 012 rule 5): one locale of one revision
// with every tenant reference resolved, as plain data an `EmailRenderer` turns into table HTML and
// a text part. The core decides what a block becomes in mail; the renderer only decides markup
// (ADR 004 rule 2), so a second renderer (or a test) sees the same choices.
//
// What mail cannot carry becomes one sentence with a link: a form, audio, a people grid and a file list link to the item's web version (the "read in browser"
// copy and its archive); a video links to the video itself. A chart is an image (`images.ts`; mail
// shows no SVG) above the table it is drawn from, in the notation of the table under the chart,
// with a link to the block on the page: with images blocked the title, table and source remain. The pieces of a `stories` block are stories,
// each a linked title with its sentence and image, read as the site reads them
// (`content/published/stories.ts`). A paywall adds nothing: restricted
// items are not sent. References fail closed as on the site: a restricted,
// deleted or unready image is left out, and a link to an item that is not published and public in
// this locale stays text.
//
// Rejected: rendering from the web's render model (`apps/web/src/lib/blocks`), which the send use
// case cannot reach (sending renders inside the core), and copying its full resolver: mail
// needs one image size, simple counters and plain links, without forms or srcsets.

import { z } from 'zod';
import { notFound } from '../errors.js';
import { Locale, dateLocale } from '../i18n/locale.js';
import { defineUseCase } from '../registry.js';
import { exampleId } from '../util/ids.js';
import { cellText, chartLanguage, checkChart } from '@mycel/chart/check';
import { allBlocks, type Block, type BlockProps, type BlockType } from '../content/blocks.js';
import { chartSpec } from '../content/blocks/chart.js';
import { overviewOf, type Overview } from '../content/published/overview.js';
import { formatEventRange } from '../content/published/event.js';
import { campaignCardOf, type CampaignStanding } from '../campaigns/card.js';
import { storiesOf } from '../content/published/stories.js';
import { statusOf } from '../content/lifecycle.js';
import type { ContentDocument } from '../content/model.js';
import { blockAnchor, contentPath } from '../content/public.js';
import type { RichTextDoc } from '../content/rich-text.js';
import { linkedItemIds } from '../content/rich-text.js';
import { t, type MessageKey } from '../i18n/index.js';
import { creditKind, variantFile, type MediaCredit, type MediaRecord } from '../media/model.js';
import type { TransactionContext } from '../ports.js';
import { chartDrawing } from '../theme/chart-image.js';
import { resolveTheme } from '../theme/contrast.js';
import { FONTS } from '../theme/fonts.js';
import { bunnyStreamVideoUrl } from '../integrations/model.js';
import { drawnCharts, type EmailCharts } from './images.js';
import '../content/ports.js';
import '../media/ports.js';
import '../theme/ports.js';
import './ports.js';

/** The widest image a mail asks for: twice the 600 px column. */
const EMAIL_IMAGE_WIDTH = 1200;

/** Where the mail points: site name, absolute root without trailing slash, default locale. */
export const EmailSite = z
  .object({
    name: z.string().min(1).max(200),
    url: z
      .string()
      .url()
      .regex(/^https?:\/\//)
      .refine((u) => !u.endsWith('/'), 'no trailing slash'),
    defaultLocale: z.string().min(2).max(10),
  })
  .strict();
export type EmailSite = z.infer<typeof EmailSite>;

export interface EmailImage {
  /** Absolute URL of a WebP variant or a mail image; a `data:` URL only in a preview. */
  src: string;
  /** `''` for a decorative image. */
  alt: string;
  width: number;
  height: number;
  caption: string | null;
  credit: string | null;
}

export interface EmailAction {
  label: string;
  /** Absolute URL. */
  href: string;
}

/** A small data table: every cell as text, as the table under a chart words it. */
export interface EmailTable {
  /** Column headings; the first column names the row. */
  columns: string[];
  rows: string[][];
  /** Per column: numbers only, which a renderer aligns to the right. */
  numeric: boolean[];
}

export type EmailBlock =
  | { type: 'heading'; text: string }
  | { type: 'rich-text'; doc: RichTextDoc }
  | { type: 'image'; image: EmailImage }
  | { type: 'gallery'; images: EmailImage[] }
  | {
      /** A hero, call to action, card or timeline event: a titled box with buttons. */
      type: 'panel';
      tone: 'plain' | 'accent';
      label: string | null;
      title: string;
      body: string | null;
      image: EmailImage | null;
      actions: EmailAction[];
    }
  | {
      type: 'callout';
      tone: 'info' | 'note' | 'warning';
      label: string;
      title: string | null;
      doc: RichTextDoc;
    }
  | { type: 'qa'; question: string; answer: RichTextDoc }
  /** A button of its own, under a text that stands outside a box. */
  | { type: 'action'; action: EmailAction }
  | { type: 'quote'; text: string; cite: string | null }
  | {
      /** A chart: the title, the drawing, the table as its text, and where it is on the site. */
      type: 'chart';
      title: string;
      /** Its alt words the chart; null where nothing may be stored or drawn (a read). */
      image: EmailImage | null;
      table: EmailTable;
      note: string | null;
      source: string;
      /** The chart's block on the web page. */
      link: EmailAction | null;
    }
  /**
   * A piece of a newsletter (ADR 042 rule 2): its title links to it, here or elsewhere; the image,
   * from the tenant's own library, is decorative beside that title.
   */
  | { type: 'story'; title: string; text: string | null; image: EmailImage | null; href: string }
  | {
      type: 'site-content';
      layout: 'cards' | 'list';
      title: string;
      text: string | null;
      image: EmailImage | null;
      href: string;
      date: string | null;
      location: string | null;
      counter: { text: string; percent: number | null } | null;
    }
  /** What mail cannot show: one sentence linking to where it can be seen. */
  | { type: 'link'; text: string; href: string };

export type EmailTone = { foreground: string; background: string };

export interface EmailDocument {
  locale: string;
  subject: string;
  title: string;
  lead: string | null;
  preheader?: string | null;
  hero: EmailImage | null;
  blocks: EmailBlock[];
  /** Item id to absolute URL, or null when that item is not public here: the text stays text. */
  links: Record<string, string | null>;
  /** This locale of the item on the site, the "read in browser" link. */
  webUrl: string;
  /** Mail-only editions have no read-in-browser link. */
  mailOnly?: boolean;
  site: { name: string; url: string };
  theme: {
    body: EmailTone;
    surface: EmailTone;
    primary: EmailTone;
    accent: EmailTone;
    muted: EmailTone;
    warning: EmailTone;
    link: string;
    headingFont: 'sans' | 'serif';
  };
  copy: { viewInBrowser: string; footer: string; footnotes: string };
  /**
   * The unsubscribe link of the footer, on a mail that goes to a list (ADR 010 rule 8); absent
   * on a rendering that is not one. `href` may be `UNSUBSCRIBE_PLACEHOLDER`.
   */
  unsubscribe?: EmailAction;
}

/**
 * Stands where a recipient's own unsubscribe link goes. An edition is rendered once and is the
 * same for everyone (ADR 018 rule 4); the delivery puts each recipient's signed link here, in
 * the HTML and in the text part. A valid address without a character HTML escapes, so every
 * renderer passes it through unchanged. `.invalid` never resolves (RFC 2606).
 */
export const UNSUBSCRIBE_PLACEHOLDER = 'https://unsubscribe.invalid/recipient';

/** A rendered mail with `url` where the placeholder stood; the HTML gets it escaped. */
export function withUnsubscribeUrl(mail: RenderedEmail, url: string): RenderedEmail {
  const escaped = url
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  return {
    html: mail.html.replaceAll(UNSUBSCRIBE_PLACEHOLDER, escaped),
    text: mail.text.replaceAll(UNSUBSCRIBE_PLACEHOLDER, url),
  };
}

/** The rendered mail; the port's answer. */
export interface RenderedEmail {
  html: string;
  text: string;
}

/** Types that become a link to the web version; `emailBlocks` makes every new type choose. */
export const EMAIL_FALLBACK_TYPES: readonly BlockType[] = [
  'form',
  'signup-form',
  'audio',
  'video',
  'people-grid',
  'file-download',
  'social-conversation',
  'podcast',
];

/**
 * The public site-root path of an item in a locale, or null: published in that locale, the rule
 * of `content.published.get`. A restricted item has an address (its teaser, ADR 016 rule 3), so a
 * link to it is a link; a zone has none.
 */
export async function publicItemPath(
  ctx: TransactionContext,
  itemId: string,
  locale: string,
  defaultLocale: string
): Promise<string | null> {
  const item = await ctx.content.get(itemId);
  if (!item || item.profile === 'zone') return null;
  const state = item.publication.find((s) => s.locale === locale && statusOf(s) === 'published');
  if (!state?.publishedRevisionId) return null;
  const revision = await ctx.content.revision(itemId, state.publishedRevisionId);
  if (!revision) return null;
  const addresses = await itemArchiveSlugs(ctx, item, revision.document);
  return contentPath({ ...item, archiveSlugs: addresses }, locale, defaultLocale);
}

/** A credit as one line, in the words the site uses ('Foto: {name}'). */
export function emailCredit(credit: MediaCredit | undefined | null, locale: string): string | null {
  if (!credit) return null;
  const words: Record<ReturnType<typeof creditKind>, MessageKey> = {
    photo: 'mail.email.credit.photo',
    illustration: 'mail.email.credit.illustration',
    other: 'mail.email.credit.other',
  };
  const line = [
    credit.work ? `${credit.work.title}, ${credit.work.maker}` : null,
    credit.photographer
      ? t(locale, words[creditKind(credit)], { name: credit.photographer })
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return line || null;
}

type Localized<T> = Partial<Record<string, T>> | undefined;

/** The inbox preview uses the lead when no override is set (ADR 043 rule 4). */
export function inboxPreview(
  override: string | undefined,
  lead: string | undefined | null
): string {
  if (override) return override;
  const text = (lead ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= 150) return text;
  const end = text.lastIndexOf(' ', 150);
  return text.slice(0, end > 0 ? end : 150).trimEnd();
}

/**
 * One locale of `doc` as mail. `doc` is the revision to show: the latest for a preview, the
 * published one for a send. Values missing in the locale are left out, as a preview does.
 */
export async function emailDocument(
  ctx: TransactionContext,
  input: {
    item: { id: string; type: 'page' | 'article'; slug: string };
    doc: ContentDocument;
    locale: string;
    site: EmailSite;
    /** Where the footer's unsubscribe link points; without it the mail has none. */
    unsubscribe?: string;
    /** The send has already read these cards to record their ids in the sent revision. */
    overviews?: ReadonlyMap<string, Overview> | undefined;
    /** Where the images of the charts come from; without it a chart has its table only. */
    charts?: EmailCharts | undefined;
  }
): Promise<EmailDocument> {
  const { item, doc, locale, site } = input;
  const l = <T>(m: Localized<T>): T | undefined => m?.[locale];
  const abs = (href: string) => (href.startsWith('/') ? `${site.url}${href}` : href);
  const archive =
    doc.type === 'article' && doc.profile === 'edition' && doc.delivery.email?.listId
      ? archiveSlugs(await ctx.mailArchives.forList(doc.delivery.email.listId))
      : undefined;
  const webUrl = abs(contentPath({ ...item, archiveSlugs: archive }, locale, site.defaultLocale));
  const mailOnly = doc.type === 'article' && doc.profile === 'edition' && !doc.delivery.web;
  const copy = (key: MessageKey, params?: Record<string, string>) => t(locale, key, params);

  const blocks = allBlocks(doc.blocks);
  const itemIds = new Set<string>();
  for (const b of blocks) for (const id of itemRefs(b)) itemIds.add(id);
  const links: Record<string, string | null> = {};
  for (const id of itemIds) {
    const path = await publicItemPath(ctx, id, locale, site.defaultLocale);
    links[id] = path === null ? null : abs(path);
  }

  const images = new Map<string, Awaited<ReturnType<typeof mediaOf>>>();
  const asset = async (mediaId: string) => {
    if (!images.has(mediaId)) images.set(mediaId, await mediaOf(ctx, mediaId, abs));
    return images.get(mediaId) ?? null;
  };
  const image = async (use: {
    mediaId: string;
    decorative?: boolean | undefined;
    alt: Localized<string> | null;
    caption?: Localized<string> | undefined;
    credit?: MediaCredit | undefined;
  }): Promise<EmailImage | null> => {
    const found = await asset(use.mediaId);
    if (!found) return null;
    const { record, ...size } = found;
    const caption = use.caption ? l(use.caption) : l(record.caption);
    return {
      ...size,
      alt: use.decorative ? '' : (l(use.alt ?? undefined) ?? ''),
      caption: caption || null,
      credit: emailCredit(use.credit ?? record.credit, locale),
    };
  };
  const actions = (list: readonly BlockProps<'cta'>['actions'][number][]): EmailAction[] =>
    list.flatMap((a) => {
      const label = l(a.label);
      const href = a.target.kind === 'item' ? links[a.target.itemId] : abs(a.target.url);
      return label && href ? [{ label, href }] : [];
    });
  const web = (key: MessageKey, params?: Record<string, string>): EmailBlock[] =>
    mailOnly ? [] : [{ type: 'link', text: copy(key, params), href: webUrl }];

  const theme = resolveTheme((await ctx.siteSettings.theme()).value);
  const out: EmailBlock[] = [];
  for (const b of doc.blocks) out.push(...(await emailBlocks(b)));

  const p = theme.palettes.light;
  const heroImage = doc.heroImageId
    ? await image({
        mediaId: doc.heroImageId,
        decorative: !l(doc.heroAlt),
        alt: doc.heroAlt ?? null,
      })
    : null;

  return {
    locale,
    subject: ('delivery' in doc ? l(doc.delivery.email?.subject) : undefined) ?? l(doc.title) ?? '',
    title: l(doc.title) ?? '',
    lead: l(doc.lead) ?? null,
    preheader: inboxPreview(
      doc.type === 'article' ? l(doc.delivery.email?.preheader) : undefined,
      l(doc.lead)
    ),
    ...(mailOnly ? { mailOnly: true } : {}),
    hero: heroImage,
    blocks: out,
    links,
    webUrl,
    site: { name: site.name, url: site.url },
    theme: {
      body: p.body,
      surface: p.surface,
      primary: p.primary,
      accent: p.accent,
      muted: p.muted,
      warning: p.warning,
      link: p.link,
      // No webfont in mail: the heading font's category picks the system stack, a slab reads as serif.
      headingFont: FONTS[theme.headingFont].category === 'sans' ? 'sans' : 'serif',
    },
    copy: {
      viewInBrowser: copy('mail.email.viewInBrowser'),
      footer: copy('mail.email.footer', { site: site.name }),
      footnotes: copy('mail.email.footnotes'),
    },
    ...(input.unsubscribe
      ? { unsubscribe: { label: copy('mail.email.unsubscribe'), href: input.unsubscribe } }
      : {}),
  };

  function cardImage(id: string | null) {
    return id ? image({ mediaId: id, decorative: true, alt: null }) : null;
  }

  function mailCounter(campaign: Pick<CampaignStanding, 'kind' | 'counter'>) {
    const counter = campaign.counter;
    if (!counter) return null;
    const value = counter.raised?.amount ?? counter.participants;
    const format = (n: number) =>
      counter.raised
        ? new Intl.NumberFormat(locale, {
            style: 'currency',
            currency: counter.raised.currency,
          }).format(n / 100)
        : new Intl.NumberFormat(locale).format(n);
    const unit = copy(`mail.email.counter.${campaign.kind}`);
    return {
      text:
        counter.target === null
          ? copy('mail.email.counter.count', { count: format(value), unit })
          : copy('mail.email.counter.goal', {
              count: format(value),
              target: format(counter.target),
              unit,
            }),
      percent:
        counter.target === null ? null : Math.min(100, Math.round((100 * value) / counter.target)),
    };
  }

  async function emailBlocks(b: Block): Promise<EmailBlock[]> {
    switch (b.type) {
      case 'heading': {
        const text = l(b.props.text);
        return text ? [{ type: 'heading', text }] : [];
      }
      case 'rich-text': {
        const d = l(b.props.content);
        return d ? [{ type: 'rich-text', doc: d }] : [];
      }
      case 'paywall':
        return [];
      case 'image': {
        const img = await image(b.props);
        return img ? [{ type: 'image', image: img }] : [];
      }
      case 'gallery': {
        const list: EmailImage[] = [];
        for (const i of b.props.images) {
          const img = await image(i);
          if (img) list.push(img);
        }
        return list.length ? [{ type: 'gallery', images: list }] : [];
      }
      case 'hero':
      case 'cta': {
        const title = l(b.props.title);
        if (!title) return [];
        const heroImage = b.type === 'hero' && b.props.image ? await image(b.props.image) : null;
        return [
          {
            type: 'panel',
            tone: b.type === 'cta' ? 'accent' : 'plain',
            label: null,
            title,
            body: l(b.props.body) ?? null,
            image: heroImage,
            actions: actions(b.props.actions),
          },
        ];
      }
      case 'cards':
        return b.props.cards.flatMap((c): EmailBlock[] => {
          const title = l(c.title);
          return title
            ? [
                {
                  type: 'panel',
                  tone: b.props.accent === 'none' ? 'plain' : 'accent',
                  label: null,
                  title,
                  body: l(c.body) ?? null,
                  image: null,
                  actions: actions(c.actions),
                },
              ]
            : [];
        });
      case 'timeline': {
        const title = l(b.props.title);
        const events = [...b.props.events].sort((x, y) =>
          b.props.order === 'newest' ? y.date.localeCompare(x.date) : x.date.localeCompare(y.date)
        );
        return [
          ...(title ? [{ type: 'heading', text: title } as const] : []),
          ...events.flatMap((e): EmailBlock[] => {
            const eventTitle = l(e.title);
            return eventTitle
              ? [
                  {
                    type: 'panel',
                    tone: 'plain',
                    label: new Intl.DateTimeFormat(dateLocale(locale), {
                      dateStyle: 'long',
                      timeZone: 'UTC',
                    }).format(new Date(`${e.date}T00:00:00Z`)),
                    title: eventTitle,
                    body: l(e.body) ?? null,
                    image: null,
                    actions: actions(e.actions),
                  },
                ]
              : [];
          }),
        ];
      }
      case 'callout': {
        const d = l(b.props.body);
        return d
          ? [
              {
                type: 'callout',
                tone: b.props.variant,
                label: copy(`mail.email.callout.${b.props.variant}`),
                title: l(b.props.title) ?? null,
                doc: d,
              },
            ]
          : [];
      }
      // Under each other in the order of the page's HTML: a mail has one column.
      case 'row': {
        const title = l(b.props.title);
        const body = l(b.props.body);
        const img = b.props.image ? await image(b.props.image) : null;
        return [
          ...(title ? [{ type: 'heading', text: title } as const] : []),
          ...(body ? [{ type: 'rich-text', doc: body } as const] : []),
          ...actions(b.props.actions).map((action) => ({ type: 'action', action }) as const),
          ...(img ? [{ type: 'image', image: img } as const] : []),
        ];
      }
      case 'faq': {
        const title = l(b.props.title);
        return [
          ...(title ? [{ type: 'heading', text: title } as const] : []),
          ...b.props.entries.flatMap((e): EmailBlock[] => {
            const question = l(e.question);
            const answer = l(e.answer);
            return question && answer ? [{ type: 'qa', question, answer }] : [];
          }),
        ];
      }
      case 'quote': {
        const text = l(b.props.text);
        if (!text) return [];
        const a = b.props.attribution;
        const who = [a.name, l(a.role)].filter(Boolean).join(', ');
        const source = l(a.source);
        const cite = [who, source].filter(Boolean).join(', ');
        return [{ type: 'quote', text, cite: cite || null }];
      }
      case 'social-conversation':
        return b.props.blueskyPost?.[locale] || b.props.mastodonPost?.[locale]
          ? web('mail.email.web.more')
          : [];
      case 'video-embed': {
        const title = l(b.props.title) ?? '';
        return [
          {
            type: 'link',
            text: copy('mail.email.web.video', { title }),
            href:
              b.props.provider === 'youtube'
                ? `https://www.youtube.com/watch?v=${encodeURIComponent(b.props.videoId)}`
                : b.props.provider === 'vimeo'
                  ? `https://vimeo.com/${encodeURIComponent(b.props.videoId)}`
                  : bunnyStreamVideoUrl(b.props.videoId),
          },
        ];
      }
      case 'form':
      case 'signup-form':
        return web('mail.email.web.form');
      case 'campaign-card': {
        const card = await campaignCardOf(
          ctx,
          await ctx.campaigns.get(b.props.campaignId),
          b.props.campaignId,
          locale
        );
        if (!card.available) return [];
        return [
          {
            type: 'site-content',
            layout: 'cards',
            title: card.landing.title,
            text: card.landing.summary,
            image: await cardImage(card.landing.imageId),
            href: abs(contentPath(card.landing, locale, site.defaultLocale)),
            date: null,
            location: null,
            counter: mailCounter(card),
          },
        ];
      }
      case 'audio':
        return web('mail.email.web.audio', { title: l(b.props.title) ?? '' });
      case 'chart': {
        // As on the site: the chart the core checks, and nothing when it does not pass (a
        // revision a newer build wrote). A locale without its own title is left out, as above.
        if (!l(b.props.title)) return [];
        const spec = chartSpec(b.props, locale, b.id);
        if (checkChart(spec).length) return [];
        const language = chartLanguage(locale);
        const { columns, rows } = spec.table;
        return [
          {
            type: 'chart',
            title: spec.title,
            image: (await input.charts?.(b.id, chartDrawing(theme, spec, locale, 'mail'))) ?? null,
            table: {
              columns,
              rows: rows.map((r) => r.map((c) => cellText(c, language))),
              numeric: columns.map((_, k) => k > 0 && rows.every((r) => typeof r[k] === 'number')),
            },
            note: spec.note ?? null,
            source: spec.source,
            link: mailOnly
              ? null
              : { label: copy('mail.email.chart.view'), href: `${webUrl}#${blockAnchor(b.id)}` },
          },
        ];
      }
      case 'stories': {
        const list: EmailBlock[] = [];
        for (const card of await storiesOf(ctx, b.props, locale, site.defaultLocale)) {
          const img = card.imageId
            ? await image({
                mediaId: card.imageId,
                decorative: !card.imageAlt,
                alt: card.imageAlt ? { [locale]: card.imageAlt } : null,
              })
            : null;
          const { title, summary: text } = card;
          list.push({ type: 'story', title, text, image: img, href: abs(card.href) });
        }
        return list;
      }
      case 'overview': {
        const { entries } =
          input.overviews?.get(b.id) ?? (await overviewOf(ctx, b.props, locale, 1));
        const layout = b.props.layout === 'list' ? 'list' : 'cards';
        const cards: EmailBlock[] = [];
        for (const entry of entries) {
          cards.push({
            type: 'site-content',
            layout,
            title: entry.title,
            text: entry.summary,
            image: layout === 'cards' ? await cardImage(entry.imageId) : null,
            href: abs(contentPath(entry, locale, site.defaultLocale)),
            date: entry.event ? formatEventRange(entry.event, locale, 'medium') : null,
            location:
              entry.event?.location ??
              (entry.event?.onlineUrl ? new URL(entry.event.onlineUrl).host : null),
            counter: entry.campaign ? mailCounter(entry.campaign) : null,
          });
        }
        return cards;
      }
      case 'people-grid':
      case 'video':
      case 'file-download':
      case 'podcast':
        return web('mail.email.web.more');
      default:
        return b satisfies never;
    }
  }
}

/** The item ids a block links to: actions and links inside rich text, every locale. */
function itemRefs(b: Block): string[] {
  const docs = (m: Localized<RichTextDoc>) =>
    Object.values(m ?? {}).flatMap((d) => (d ? linkedItemIds(d) : []));
  const acts = (list: readonly { target: { kind: string; itemId?: string } }[]) =>
    list.flatMap((a) => (a.target.kind === 'item' && a.target.itemId ? [a.target.itemId] : []));
  switch (b.type) {
    case 'rich-text':
      return docs(b.props.content);
    case 'callout':
      return docs(b.props.body);
    case 'row':
      return [...docs(b.props.body), ...acts(b.props.actions)];
    case 'faq':
      return b.props.entries.flatMap((e) => docs(e.answer));
    case 'hero':
    case 'cta':
      return acts(b.props.actions);
    case 'cards':
      return b.props.cards.flatMap((c) => acts(c.actions));
    case 'timeline':
      return b.props.events.flatMap((e) => acts(e.actions));
    default:
      return [];
  }
}

/** A public, ready image's widest WebP variant up to the mail's width; anything else is none. */
async function mediaOf(
  ctx: TransactionContext,
  mediaId: string,
  abs: (path: string) => string
): Promise<(Pick<EmailImage, 'src' | 'width' | 'height'> & { record: MediaRecord }) | null> {
  const asset = await ctx.media.get(mediaId);
  if (!asset || asset.deletedAt || asset.access !== 'public') return null;
  if (asset.kind !== 'image' || asset.state !== 'ready') return null;
  const sized = asset.variants
    .filter((v) => v.format === 'webp' && /^w\d+$/.test(v.name) && v.width && v.height)
    .sort((a, b) => a.width! - b.width!);
  const best = [...sized].reverse().find((v) => v.width! <= EMAIL_IMAGE_WIDTH) ?? sized[0];
  if (!best) return null;
  return {
    src: abs(ctx.delivery.variantPath(asset.id, variantFile(best))),
    width: best.width!,
    height: best.height!,
    record: asset,
  };
}

/** These blocks have no inline representation of their content in the mail. */
export const EMAIL_WEB_ONLY_BLOCKS: readonly BlockType[] = [
  'social-conversation',
  'form',
  'signup-form',
  'audio',
  'people-grid',
  'video',
  'file-download',
  'podcast',
  'paywall',
];

export const getEmail = defineUseCase({
  name: 'mailing.email.get',
  kind: 'query',
  description:
    "Render one locale of an item's latest revision as the newsletter e-mail it would become: subject, HTML and text part. Sends nothing; `site` is the site's name, absolute root URL and default locale, which the links in the mail point at. A chart has only its table here, unless `drawCharts` asks for its image inside the HTML (a large answer, for showing the mail on a page); a mail that is sent always has the image.",
  requires: 'content:read',
  input: z
    .object({
      itemId: z.string().guid(),
      locale: Locale,
      site: EmailSite,
      drawCharts: z.boolean().optional(),
    })
    .strict(),
  output: z.object({ subject: z.string(), html: z.string(), text: z.string() }),
  examples: [
    {
      input: {
        itemId: exampleId(0x1),
        locale: 'nl',
        site: { name: 'Probe', url: 'https://probe.example.org', defaultLocale: 'nl' },
      },
    },
  ],
  async handler(ctx, { itemId, locale, site, drawCharts }) {
    const item = await ctx.content.get(itemId);
    if (!item) throw notFound('content item');
    const revision = await ctx.content.revision(itemId, item.latestRevisionId);
    if (!revision) throw notFound('revision');
    const email = await emailDocument(ctx, {
      item,
      doc: revision.document,
      locale,
      site,
      charts: drawCharts ? drawnCharts(ctx) : undefined,
    });
    return { subject: email.subject, ...ctx.emailRenderer.render(email) };
  },
});
