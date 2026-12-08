// The archive uses the published card query so the site, API and MCP share the same locale and
// teaser rules. Rejected: filtering editorial list rows, which can reflect an unpublished draft.
import { z } from 'zod';
import { notFound } from '../../errors.js';
import { Locale, pickAny } from '../../i18n/locale.js';
import { defineUseCase } from '../../registry.js';
import { MAX_PAGE_SIZE } from '../../util/page-size.js';
import { Section, SectionLinkKind, Slug } from '../model.js';
import { cardEntry, OverviewEntry } from './overview.js';
import { cardRecordings } from './recording.js';

export const getPublicSection = defineUseCase({
  name: 'content.public_section.get',
  kind: 'query',
  requires: 'content:read',
  description:
    'Read a section and its newest published article cards, including teasers, in one locale.',
  input: z.object({
    slug: Slug,
    locale: Locale,
    offset: z.number().int().min(0).max(100_000).default(0),
    limit: z.number().int().min(1).max(MAX_PAGE_SIZE).default(9),
  }),
  output: z.object({
    section: Section.pick({ slug: true, imageId: true, imagePlacement: true }).extend({
      title: z.string(),
      description: z.string().nullable(),
      links: z.array(
        z.object({
          kind: SectionLinkKind,
          url: z.string().url(),
          label: z.string().nullable(),
        })
      ),
    }),
    locale: Locale,
    articles: z.array(OverviewEntry),
    nextOffset: z.number().int().nullable(),
  }),
  resource: { uriTemplate: 'mycel://public-section/{slug}/{locale}' },
  examples: [{ input: { slug: 'city', locale: 'en' } }],
  async handler(ctx, { slug, locale, offset, limit }) {
    const section = await ctx.sections.findBySlug(slug);
    if (!section) throw notFound('section');
    const rows = await ctx.content.publishedCards(
      { locale, type: 'article', sectionId: section.id, order: 'newest', restricted: true },
      offset,
      limit + 1
    );
    if (offset > 0 && !rows.length) throw notFound('section archive page');
    const page = rows.slice(0, limit);
    const images = (await ctx.siteSettings.images()).value;
    const { timeZone } = (await ctx.siteSettings.general()).value;
    const recordings = await cardRecordings(
      ctx,
      page.map((row) => row.document)
    );
    return {
      section: {
        slug,
        title: pickAny(section.title, locale) ?? slug,
        description: section.description?.[locale] ?? null,
        imageId: section.imageId,
        imagePlacement: section.imagePlacement,
        links: section.links.map(({ kind, url, label }) => ({
          kind,
          url,
          label: kind === 'other' && label ? (pickAny(label, locale) ?? null) : null,
        })),
      },
      locale,
      articles: page.map((row) => cardEntry(row, false, locale, images, timeZone, recordings)),
      nextOffset: rows.length > limit && offset + limit <= 100_000 ? offset + limit : null,
    };
  },
});

export const listPublicSections = defineUseCase({
  name: 'content.public_section.list',
  kind: 'query',
  requires: 'content:read',
  description: 'List public section slugs for discovery and sitemaps.',
  input: z.object({
    after: z.string().guid().optional(),
    limit: z.number().int().min(1).max(MAX_PAGE_SIZE).default(50),
  }),
  output: z.object({ slugs: z.array(Slug), next: z.string().guid().nullable() }),
  examples: [{ input: {} }],
  async handler(ctx, { after, limit }) {
    const page = await ctx.sections.list(after ?? null, limit);
    return { slugs: page.rows.map((section) => section.slug), next: page.next };
  },
});
