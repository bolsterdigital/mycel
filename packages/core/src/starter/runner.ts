// A site as data, and the one runner that puts such a definition into a tenant: the examples of a
// new site (`pack.ts`) and the demo sites (`testing/sites/`). The runner goes through the use cases
// only, as an editor would, so validation, revisions, publication, references and the search index
// apply to this content exactly as to any other. It is additive and idempotent: what a definition
// names and the tenant already has (found by slug, filename or name) is kept untouched, what is
// missing is made. That lets a test server be brought up to date after a new feature without a
// reseed. A run that broke off is another matter: what it left half done is only finished with
// `resume`, for the caller who knows that nobody else made it. A definition may also
// point at items the tenant had before it, an import for instance, by slug (`refs.existing`);
// those are looked up before anything is made and never changed. Items are
// made in two rounds, as the WordPress importer does: every missing item first as an empty
// draft, so any document can link to any item, then filled, revised and published. A
// site's look (theme, logo, footer text) is set only while the tenant still has the default,
// that is a document nobody ever saved, so a run never undoes what an editor chose since. A
// section's cover and subscription links likewise: set on an existing section only while it has
// neither, so a programme added before covers existed gets them on the next run.
// A managed video is never made here: it is large, lives at a provider only some installations have,
// and is ready minutes later. A definition names one the site may have, and an item that shows it
// waits for the run that finds it.
// Rejected: SQL or a repository write (skips the checks a use case makes), a WXR file through the
// importer (knows nothing of campaigns, forms or navigation), one script per feature (not
// repeatable, not reviewed, never complete), and one transaction around the run, which would undo
// a broken one by itself but hold its locks while every photo is scaled.

import type { z } from 'zod';
import type { ContentItem, ContentType, SectionInput } from '../content/model.js';
import type { PodcastInput } from '../content/podcast/model.js';
import type { NavigationDocument } from '../navigation/model.js';
import type { Invoker } from '../invoke.js';
import type { Principal } from '../principal.js';
import type { FormDefinition, FormKind } from '../forms/model.js';
import type { FormMailConfig } from '../forms/mail-model.js';
import type { BlockInput } from '../content/blocks.js';
import { useCases } from '../use-cases.js';
import { bytesToBase64 } from '../util/bytes.js';
import { actorRef } from '../util/log.js';
import type { L } from './rich.js';

type DocumentInput = z.input<typeof useCases.createItem.input>['document'];
type PersonInput = Omit<z.input<typeof useCases.createPerson.input>, 'slug' | 'imageId'>;
type UploadInput = z.input<typeof useCases.uploadMedia.input>;
type CampaignInput = z.input<typeof useCases.createCampaign.input>;
type TierInput = Omit<z.input<typeof useCases.createAccessTier.input>, 'slug'>;
type ThemeDef = z.input<typeof useCases.updateSiteTheme.input>['theme'];
type ChromeDef = z.input<typeof useCases.updateSiteChrome.input>['chrome'];
type FooterDef = ChromeDef['footer'];

/** The ids of what the run found or made, by the definition's keys. */
export interface SiteRefs {
  media(key: string): string;
  person(key: string): string;
  group(key: string): string;
  section(key: string): string;
  podcast(key: string): string;
  /** Only in an item that names it (`ItemDef.video`): the site may not have it. */
  video(key: string): string;
  form(key: string): string;
  item(key: string): string;
  campaign(key: string): string;
  pattern(key: string): string;
  tier(key: string): string;
  /**
   * An item the tenant already has and this definition does not make, such as an imported
   * article, by slug. `type` is needed only when a page and an article share the slug.
   */
  existing(slug: string, type?: ContentType): string;
}

export interface MediaDef {
  key: string;
  /** Also how a later run recognises the asset: one filename, one asset. */
  filename: string;
  contentType: string;
  editorial?: Pick<UploadInput, 'caption' | 'credit' | 'source' | 'licence' | 'focal'>;
}

export interface PersonDef {
  key: string;
  slug: string;
  person: PersonInput;
  /** A media key: the person's portrait. */
  image?: string;
}

export interface GroupDef {
  key: string;
  /** Also how a later run recognises the group, in the site's default locale. */
  name: L;
  people: string[];
}

export interface SectionDef {
  key: string;
  slug: string;
  title: L;
  description?: L;
  /** A media key: the section's cover on its public page. */
  image?: string;
  /** Where to follow it elsewhere, in order (`content.section.create`). */
  links?: z.input<typeof SectionInput>['links'];
}

/** What can be followed by mail, by its key, and the key of the signup form for it. */
export type FollowDef = ({ section: string } | { podcast: string }) & { form: string };

/** A podcast of the site, switched on when the site first gets it. */
export type PodcastDef = Omit<z.input<typeof PodcastInput>, 'imageId' | 'imagePlacement'> & {
  key: string;
  slug: string;
  /** A media key: the square cover is cut from it. */
  image?: string;
};

/** A managed video somebody uploaded into the site. */
export interface VideoDef {
  key: string;
  /** How a run recognises the video, in the site's default locale. */
  title: L;
}

export interface TierDef {
  key: string;
  /** Also how a later run recognises the tier. */
  slug: string;
  tier: TierInput;
}

export interface FormDef {
  key: string;
  kind: FormKind;
  /** Also how a later run recognises the form, in the site's default locale. */
  name: L;
  /** A membership form: the key of the paid tier it sells. */
  tier?: string;
  /** The list a signup form subscribes to; `news`, as a new form has it, when absent. */
  list?: string;
  /**
   * The fields as the definition wants them, from the fields the form has now. It must return
   * its input unchanged once applied (add what is missing, by name), because it also runs on a
   * form a previous run made: that is how an existing form gains a newer definition's fields.
   */
  fields?: (fields: FormDefinition['fields']) => FormDefinition['fields'];
  /** Notifications and receipt (ADR 023), saved while the tenant has none for this form. */
  mail?: Omit<FormMailConfig, 'formId'>;
}

export interface ItemDef {
  key: string;
  slug: string;
  document(refs: SiteRefs): DocumentInput;
  /**
   * An episode's own MP3 (`content.episode_audio`), read through `load` and uploaded when the item
   * is filled; the document says which podcast it is an episode of.
   */
  recording?: FileDef;
  /** A video key: the item is left out of the run while the site has no such video ready. */
  video?: string;
  /**
   * Earlier versions, saved before `document`: the item then has a revision history. Locales in
   * `behind` are published on the last of these, so their translation lags the latest revision.
   */
  earlier?: (refs: SiteRefs) => DocumentInput[];
  behind?: string[];
  /** `published` (default), `draft`, or `scheduled` for `at`. */
  status?: 'published' | 'draft' | 'scheduled';
  /** The first publication, in the past: an archive spread over time (ADR 012 rule 4). */
  publishedAt?: string;
  /** For `scheduled`: when, in the future. */
  at?: string;
}

export interface PatternDef {
  key: string;
  /** Also how a later run recognises the pattern, in the site's default locale. */
  name: L;
  intendedType: 'page' | 'article';
  blocks(refs: SiteRefs): BlockInput[];
}

export interface CampaignDef {
  key: string;
  kind: CampaignInput['kind'];
  /** An item key: the public page that carries the campaign. */
  landing: string;
  form?: string;
  goal?: CampaignInput['goal'];
  open?: boolean;
}

/** A file the definition's `load` reads, like a media file, without a library entry. */
export type FileDef = Pick<MediaDef, 'filename' | 'contentType'>;

export interface SiteDefinition {
  defaultLocale: string;
  locales: string[];
  /** The site's theme (ADR 013 rule 1), including the header and footer roles. */
  theme?: ThemeDef;
  /** The site's logo, read through `load` and processed as an upload in the admin is. */
  logo?: FileDef;
  /** The footer text per locale (`site.chrome`); the footer's menus are the navigation's. */
  footerText?: FooterDef;
  /** The logo carries the site's name, so the header shows it alone (`site.chrome`). */
  logoHasName?: boolean;
  /** The site's own social profiles, icons in the footer (`site.chrome`). */
  social?: NonNullable<ChromeDef['social']>;
  /** A media key: the site's default image, the end of every card's image chain. */
  defaultImage?: string;
  media: MediaDef[];
  people: PersonDef[];
  groups: GroupDef[];
  sections: SectionDef[];
  podcasts?: PodcastDef[];
  videos?: VideoDef[];
  tiers: TierDef[];
  forms: FormDef[];
  items: ItemDef[];
  patterns: PatternDef[];
  campaigns: CampaignDef[];
  /** Saved and published in every locale while the site has no published navigation. */
  navigation?(refs: SiteRefs): NavigationDocument;
  /**
   * Sections followed by mail: the key of the section and of its signup form. Switched
   * on at the end of the run, after the items, so the site's own articles announce nothing.
   */
  follows?: FollowDef[];
}

export interface SeededItem {
  key: string;
  item: ContentItem;
  /** Made by this run; false when the tenant already had it. */
  created: boolean;
}

export interface SiteSeed {
  refs: SiteRefs;
  items: SeededItem[];
  /** The keys of the items that wait for a video the site does not have. */
  waiting: string[];
  /** Every key this run made, by kind, for the run's summary. */
  created: Record<string, string[]>;
}

/** The bytes of a definition's file. */
export type LoadMedia = (media: MediaDef) => Promise<Uint8Array>;

export interface PlaceOptions {
  load: LoadMedia;
  /**
   * The present, as the tenant's clock has it. A definition has fixed dates: a first publication
   * after `now` is published without its date, a schedule before `now` is published at once.
   */
  now?: Date;
  /**
   * Finish what an earlier run of this definition by the same principal left half done: an item it
   * drafted and never published is filled again, a form it had not named yet is taken over, and a
   * campaign that never opened opens. Off by default, because on any other site these are somebody's
   * work in progress. Only for a definition that publishes every item it makes.
   */
  resume?: boolean;
}

function lookup(kind: string, ids: Map<string, string>) {
  return (key: string) => {
    const id = ids.get(key);
    if (!id) throw new Error(`site definition: no ${kind} "${key}"`);
    return id;
  };
}

/** Every page of a cursor list. */
async function all<T>(page: (after?: string) => Promise<{ rows: T[]; next: string | null }>) {
  const rows: T[] = [];
  let after: string | undefined;
  do {
    const result = await page(after);
    rows.push(...result.rows);
    after = result.next ?? undefined;
  } while (after);
  return rows;
}

/** One run of a definition: who runs it, what it found or made, and when "now" is. */
interface Run {
  invoker: Invoker;
  principal: Principal;
  site: SiteDefinition;
  refs: SiteRefs;
  ids: Record<Exclude<keyof SiteRefs, 'existing'>, Map<string, string>>;
  created: Record<string, string[]>;
  now: Date;
  resume: boolean;
}

/** The name in the site's default locale: how a group, form or pattern is recognised. */
const nameIn = (run: Run, name: L) => name[run.site.defaultLocale] ?? Object.values(name)[0];

/** For every definition: the id of what the tenant has, else of what `make` creates. */
async function ensure<D extends { key: string }>(
  run: Run,
  kind: keyof Run['ids'],
  defs: readonly D[],
  found: (def: D) => string | undefined,
  make: (def: D) => Promise<string>
) {
  for (const def of defs) {
    let id = found(def);
    if (!id) {
      id = await named(`${kind} ${def.key}`, () => make(def));
      (run.created[kind] ??= []).push(def.key);
    }
    run.ids[kind].set(def.key, id);
  }
}

export async function placeSite(
  invoker: Invoker,
  principal: Principal,
  definition: SiteDefinition,
  { load, now = new Date(), resume = false }: PlaceOptions
): Promise<SiteSeed> {
  const kinds = [
    'media',
    'person',
    'group',
    'section',
    'podcast',
    'video',
    'form',
    'item',
    'campaign',
    'pattern',
    'tier',
  ] as const;
  const ids = Object.fromEntries(kinds.map((k) => [k, new Map<string, string>()])) as Run['ids'];
  const existing = await findExisting(invoker, principal, definition);
  ids.video = await findVideos(invoker, principal, definition);
  const waits = ({ video }: ItemDef) => !!video && !ids.video.has(video);
  const site = { ...definition, items: definition.items.filter((item) => !waits(item)) };
  const refs = {
    ...Object.fromEntries(kinds.map((k) => [k, lookup(k, ids[k])])),
    existing: (slug: string, type?: ContentType) => existing.get(existingKey(slug, type))!,
  } as unknown as SiteRefs;
  const run: Run = { invoker, principal, site, refs, ids, created: {}, now, resume };

  await seedLook(run, load);
  await seedMedia(run, load);
  await seedDefaultImage(run);
  await seedRegister(run);
  await seedPodcasts(run);
  await seedTiers(run);
  await seedForms(run);
  const { fresh, kept } = await draftItems(run);
  await seedPatterns(run);
  const opening = await seedCampaigns(run);
  const seeded: SeededItem[] = [];
  for (const entry of fresh)
    seeded.push(await named(`item ${entry.def.key}`, () => fill(run, entry, load)));
  for (const campaignId of opening) {
    const campaign = await invoker.run(useCases.getCampaign, principal, { campaignId });
    await invoker.run(useCases.openCampaign, principal, {
      campaignId,
      baseUpdatedAt: campaign.updatedAt,
    });
  }
  await seedNavigation(run);
  await seedFollows(run);

  const byKey = new Map([...kept, ...seeded].map((s) => [s.key, s]));
  return {
    refs,
    items: site.items.map((d) => byKey.get(d.key)!),
    waiting: definition.items.filter(waits).map((d) => d.key),
    created: run.created,
  };
}

/** The videos of the definition that the site has, ready to play, by key. */
async function findVideos(invoker: Invoker, principal: Principal, site: SiteDefinition) {
  const found = new Map<string, string>();
  if (!site.videos?.length) return found;
  const { videos } = await invoker.run(useCases.listVideos, principal, {});
  for (const { key, title } of site.videos) {
    const wanted = title[site.defaultLocale];
    const video = videos.find(
      (v) => v.state === 'ready' && v.metadata.title[site.defaultLocale] === wanted
    );
    if (video) found.set(key, video.id);
  }
  return found;
}

const existingKey = (slug: string, type?: ContentType) => `${type ?? '*'}:${slug}`;

/**
 * Every item the definition names with `refs.existing`, found before the run makes anything, so a
 * slug that is missing or names both a page and an article stops the run on a still untouched
 * tenant. The names are read by calling the definition's documents, patterns and navigation
 * once with placeholder ids. Rejected: listing the slugs in the definition beside where they are
 * used (two places to keep in step), and a lookup during the run (the callbacks are synchronous).
 */
async function findExisting(invoker: Invoker, principal: Principal, site: SiteDefinition) {
  const wanted = new Map<string, { slug: string; type?: ContentType }>();
  const recording: SiteRefs = {
    ...placeholderRefs,
    existing: (slug, type) => {
      wanted.set(existingKey(slug, type), { slug, ...(type && { type }) });
      return PLACEHOLDER;
    },
  };
  for (const item of site.items) {
    item.document(recording);
    item.earlier?.(recording);
  }
  for (const pattern of site.patterns) pattern.blocks(recording);
  site.navigation?.(recording);

  const found = new Map<string, string>();
  for (const [key, { slug, type }] of wanted) {
    const matches: ContentItem[] = [];
    for (const t of type ? [type] : (['article', 'page'] as const)) {
      const { items } = await invoker.run(useCases.listItems, principal, { type: t, slug });
      matches.push(...items.filter((i) => i.slug === slug));
    }
    if (matches.length !== 1)
      throw new Error(
        matches.length
          ? `site definition: "${slug}" is both a page and an article; name the type`
          : `site definition: the tenant has no ${type ?? 'item'} "${slug}"`
      );
    found.set(key, matches[0]!.id);
  }
  return found;
}

/**
 * Theme, logo and the chrome (footer text, a logo that carries the name), each only while its document is at version 0: never saved, so
 * still the platform default. Rejected: comparing values with the definition, which would
 * overwrite an editor's later choice on the next run.
 */
async function seedLook(run: Run, load: LoadMedia) {
  const { invoker, principal, site } = run;
  const made = (what: string) => (run.created[what] ??= []).push(what);
  if (site.theme) {
    const { version } = await invoker.run(useCases.getSiteTheme, principal, {});
    if (version === 0) {
      await named('theme', () =>
        invoker.run(useCases.updateSiteTheme, principal, { baseVersion: 0, theme: site.theme! })
      );
      made('theme');
    }
  }
  if (site.logo) {
    const { version } = await invoker.run(useCases.getBrandAsset, principal, { kind: 'logo' });
    if (version === 0) {
      const bytes = await load({ key: 'logo', ...site.logo });
      await named('logo', () =>
        invoker.run(useCases.putBrandAsset, principal, {
          kind: 'logo',
          baseVersion: 0,
          contentType: site.logo!.contentType,
          bytes: bytesToBase64(bytes),
        })
      );
      made('logo');
    }
  }
  if (site.footerText || site.logoHasName || site.social) {
    const { version } = await invoker.run(useCases.getSiteChrome, principal, {});
    if (version === 0) {
      await named('footer text', () =>
        invoker.run(useCases.updateSiteChrome, principal, {
          baseVersion: 0,
          chrome: {
            footer: site.footerText ?? {},
            ...(site.logoHasName ? { logoHasName: true } : {}),
            ...(site.social ? { social: site.social } : {}),
          },
        })
      );
      made('footer text');
    }
  }
}

/** The site's default image, like the look only while `site.images` is at version 0. */
async function seedDefaultImage(run: Run) {
  const { invoker, principal, site, refs } = run;
  if (!site.defaultImage) return;
  const { version, value } = await invoker.run(useCases.getSiteImages, principal, {});
  if (version !== 0) return;
  await named('default image', () =>
    invoker.run(useCases.updateSiteImages, principal, {
      baseVersion: 0,
      images: { ...value, defaultImageId: refs.media(site.defaultImage!) },
    })
  );
  (run.created['default image'] ??= []).push('default image');
}

async function seedMedia(run: Run, load: LoadMedia) {
  const { invoker, principal } = run;
  const existing = new Map<string, string>();
  for (const media of run.site.media) {
    const kind = media.contentType.startsWith('image/')
      ? 'image'
      : media.contentType.startsWith('audio/')
        ? 'audio'
        : 'document';
    const { items } = await invoker.run(useCases.listMedia, principal, { kind, q: media.filename });
    const id = items.find((m) => m.filename === media.filename)?.id;
    if (id) existing.set(media.filename, id);
  }
  await ensure(
    run,
    'media',
    run.site.media,
    (m) => existing.get(m.filename),
    async (m) =>
      (
        await invoker.run(useCases.uploadMedia, principal, {
          filename: m.filename,
          contentType: m.contentType,
          bytes: bytesToBase64(await load(m)),
          ...m.editorial,
        })
      ).id
  );
}

async function seedRegister(run: Run) {
  const { invoker, principal, site, refs } = run;
  const people = await all(async (after) => {
    const page = await invoker.run(useCases.listPeople, principal, { after, limit: 100 });
    return { rows: page.people, next: page.next };
  });
  await ensure(
    run,
    'person',
    site.people,
    (d) => people.find((p) => p.slug === d.slug)?.id,
    async (d) =>
      (
        await invoker.run(useCases.createPerson, principal, {
          ...d.person,
          slug: d.slug,
          ...(d.image && { imageId: refs.media(d.image) }),
        })
      ).id
  );
  const { groups } = await invoker.run(useCases.listPersonGroups, principal, { limit: 100 });
  await ensure(
    run,
    'group',
    site.groups,
    (d) => groups.find((g) => nameIn(run, g.name) === nameIn(run, d.name))?.id,
    async (d) =>
      (
        await invoker.run(useCases.createPersonGroup, principal, {
          name: d.name,
          personIds: d.people.map(refs.person),
        })
      ).id
  );
  const sections = await all(async (after) => {
    const page = await invoker.run(useCases.listSections, principal, { after, limit: 100 });
    return { rows: page.sections, next: page.next };
  });
  const cover = ({ image, links }: SectionDef) => ({
    ...(image && { imageId: refs.media(image) }),
    ...(links && { links }),
  });
  await ensure(
    run,
    'section',
    site.sections,
    (d) => sections.find((s) => s.slug === d.slug)?.id,
    async (d) => {
      const { key: _key, image: _image, links: _links, ...input } = d;
      return (await invoker.run(useCases.createSection, principal, { ...input, ...cover(d) })).id;
    }
  );
  for (const d of site.sections) {
    const section = sections.find((s) => s.slug === d.slug);
    if (!section || section.imageId || section.links.length || !(d.image || d.links)) continue;
    await named(`section ${d.key} cover`, () =>
      invoker.run(useCases.updateSection, principal, {
        sectionId: section.id,
        baseUpdatedAt: section.updatedAt,
        title: section.title,
        order: section.order,
        ...(section.description && { description: section.description }),
        ...cover(d),
      })
    );
    (run.created.section ??= []).push(`${d.key} cover`);
  }
}

async function seedPodcasts(run: Run) {
  const { invoker, principal, refs } = run;
  const podcasts = await all(async (after) => {
    const page = await invoker.run(useCases.listPodcasts, principal, { after, limit: 100 });
    return { rows: page.podcasts, next: page.next };
  });
  await ensure(
    run,
    'podcast',
    run.site.podcasts ?? [],
    (d) => podcasts.find((p) => p.slug === d.slug)?.id,
    async ({ key: _key, image, ...input }) => {
      const made = await invoker.run(useCases.createPodcast, principal, {
        ...input,
        ...(image && { imageId: refs.media(image) }),
      });
      await invoker.run(useCases.publishPodcast, principal, {
        podcastId: made.id,
        baseUpdatedAt: made.updatedAt,
      });
      return made.id;
    }
  );
}

async function seedTiers(run: Run) {
  const { invoker, principal } = run;
  const tiers = await all(async (after) => {
    const page = await invoker.run(useCases.listAccessTiers, principal, { after, limit: 100 });
    return { rows: page.tiers, next: page.next };
  });
  await ensure(
    run,
    'tier',
    run.site.tiers,
    (d) => tiers.find((t) => t.slug === d.slug)?.id,
    async (d) =>
      (await invoker.run(useCases.createAccessTier, principal, { ...d.tier, slug: d.slug })).id
  );
}

/**
 * Forms are made, named and shaped, and a found form gains the fields a newer definition adds.
 * Their notifications go into the tenant's one mail document, only for a form it does not name.
 */
async function seedForms(run: Run) {
  const { invoker, principal, refs } = run;
  const { forms } = await invoker.run(useCases.listForms, principal, {});
  await ensure(
    run,
    'form',
    run.site.forms,
    (d) =>
      forms.find(
        (f) =>
          f.kind === d.kind && (f.name ? nameIn(run, f.name) === nameIn(run, d.name) : run.resume)
      )?.id,
    async (d) =>
      (
        await invoker.run(useCases.createForm, principal, {
          kind: d.kind,
          ...(d.tier && { tierId: refs.tier(d.tier) }),
        })
      ).id
  );
  for (const def of run.site.forms) {
    const id = refs.form(def.key);
    const { form, version } = await invoker.run(useCases.getFormForAuthoring, principal, { id });
    const fields = def.fields ? def.fields(form.fields) : form.fields;
    const kept = form.name && nameIn(run, form.name) === nameIn(run, def.name);
    const list = def.list ?? form.list;
    if (kept && list === form.list && JSON.stringify(fields) === JSON.stringify(form.fields))
      continue;
    await named(`form ${def.key}`, () =>
      invoker.run(useCases.updateForm, principal, {
        baseVersion: version,
        value: { ...form, name: def.name, list, fields },
      })
    );
    if (kept) (run.created['form fields'] ??= []).push(def.key);
  }
  const mailed = run.site.forms.filter((d) => d.mail);
  if (!mailed.length) return;
  const state = await invoker.run(useCases.getFormMailSettings, principal, {});
  const missing = mailed.filter(
    (d) => !state.value.forms.some((f) => f.formId === refs.form(d.key))
  );
  if (!missing.length) return;
  await named('form mail', () =>
    invoker.run(useCases.updateFormMailSettings, principal, {
      baseVersion: state.version,
      value: {
        ...state.value,
        forms: [
          ...state.value.forms,
          ...missing.map((d) => ({ ...d.mail!, formId: refs.form(d.key) })),
        ],
      },
    })
  );
  (run.created['form mail'] ??= []).push(...missing.map((d) => d.key));
}

/** A section or podcast without a follow gets the definition's, switched on; an existing one stays. */
async function seedFollows(run: Run) {
  const { invoker, principal, refs } = run;
  if (!run.site.follows?.length) return;
  const { follows } = await invoker.run(useCases.listFollows, principal, {});
  for (const def of run.site.follows) {
    const key = 'podcast' in def ? def.podcast : def.section;
    const target =
      'podcast' in def
        ? { podcastId: refs.podcast(def.podcast) }
        : { sectionId: refs.section(def.section) };
    const id = target.podcastId ?? target.sectionId;
    if (follows.some((f) => (f.podcastId ?? f.sectionId) === id)) continue;
    await named(`follow ${key}`, () =>
      invoker.run(useCases.updateFollow, principal, {
        ...target,
        formId: refs.form(def.form),
        enabled: true,
      })
    );
    (run.created['follow'] ??= []).push(key);
  }
}

interface Fresh {
  def: ItemDef;
  item: ContentItem;
  revisionId: string;
}

/** Whether an earlier run by this principal made `item` and broke off before publishing it. */
async function unfinished({ invoker, principal }: Run, item: ContentItem) {
  if (item.publication.some((p) => p.status !== 'draft')) return false;
  const { revision } = await invoker.run(useCases.getItem, principal, { itemId: item.id });
  return actorRef(revision.actor) === actorRef(principal.actor);
}

/** Round one: every missing item as an empty draft of the right type and profile. */
async function draftItems(run: Run) {
  const { invoker, principal } = run;
  const fresh: Fresh[] = [];
  const kept: SeededItem[] = [];
  const found = new Map<string, ContentItem>();
  for (const def of run.site.items) {
    const { type } = def.document(placeholderRefs);
    const { items } = await invoker.run(useCases.listItems, principal, { type, slug: def.slug });
    const [item] = items;
    if (!item) continue;
    found.set(def.key, item);
    if (run.resume && (await unfinished(run, item)))
      fresh.push({ def, item, revisionId: item.latestRevisionId });
    else kept.push({ key: def.key, item, created: false });
  }
  await ensure(
    run,
    'item',
    run.site.items,
    (def) => found.get(def.key)?.id,
    async (def) => {
      const skeleton = def.document(placeholderRefs);
      const { item, revision } = await invoker.run(useCases.createItem, principal, {
        slug: def.slug,
        document: {
          type: skeleton.type,
          title: skeleton.title,
          defaultLocale: skeleton.defaultLocale,
          locales: skeleton.locales,
          blocks: [],
          ...(skeleton.type === 'page' && skeleton.profile && { profile: skeleton.profile }),
        } as DocumentInput,
      });
      fresh.push({ def, item, revisionId: revision.id });
      return item.id;
    }
  );
  return { fresh, kept };
}

async function seedPatterns(run: Run) {
  const { invoker, principal, refs } = run;
  const patterns = await all(async (after) => {
    const page = await invoker.run(useCases.listPatterns, principal, { after, limit: 100 });
    return { rows: page.patterns, next: page.next };
  });
  await ensure(
    run,
    'pattern',
    run.site.patterns,
    (d) => patterns.find((p) => nameIn(run, p.name) === nameIn(run, d.name))?.id,
    async (d) =>
      (
        await invoker.run(useCases.createPattern, principal, {
          name: d.name,
          intendedType: d.intendedType,
          blocks: d.blocks(refs),
        })
      ).id
  );
}

/**
 * A campaign before the documents: a card in any item names it. Its landing page is still a
 * draft here; the campaigns this run made open once that page is published.
 */
async function seedCampaigns(run: Run): Promise<string[]> {
  const { invoker, principal, refs } = run;
  const { campaigns } = await invoker.run(useCases.listCampaigns, principal, { limit: 100 });
  const opening: string[] = [];
  await ensure(
    run,
    'campaign',
    run.site.campaigns,
    (d) => {
      const found = campaigns.find((c) => c.landingItemId === refs.item(d.landing));
      if (run.resume && found?.participation.state === 'draft' && d.open !== false)
        opening.push(found.id);
      return found?.id;
    },
    async (d) => {
      const { id } = await invoker.run(useCases.createCampaign, principal, {
        kind: d.kind,
        landingItemId: refs.item(d.landing),
        formId: d.form ? refs.form(d.form) : null,
        goal: d.goal ?? null,
      });
      if (d.open !== false) opening.push(id);
      return id;
    }
  );
  return opening;
}

/** Round two: fill, revise and publish or schedule an item this run made. */
async function fill(
  run: Run,
  { def, item, revisionId }: Fresh,
  load: LoadMedia
): Promise<SeededItem> {
  const { invoker, principal, refs, now } = run;
  let base = revisionId;
  const save = async (document: DocumentInput) => {
    const saved = await invoker.run(useCases.updateItem, principal, {
      itemId: item.id,
      baseRevisionId: base,
      document,
    });
    base = saved.revision.id;
  };
  const first = def.publishedAt && Date.parse(def.publishedAt) <= now.getTime();
  const publish = (locale: string) =>
    invoker.run(useCases.publishItem, principal, {
      itemId: item.id,
      revisionId: base,
      locale,
      ...(first && { firstPublishedAt: def.publishedAt }),
    });
  const document = def.recording
    ? withRecording(def.document(refs), await uploadRecording(run, def, load))
    : def.document(refs);
  const status =
    def.status === 'scheduled' && Date.parse(def.at!) <= now.getTime()
      ? 'published'
      : (def.status ?? 'published');
  for (const earlier of def.earlier?.(refs) ?? []) await save(earlier);
  if (status === 'published') for (const locale of def.behind ?? []) await publish(locale);
  await save(document);
  const locales = document.locales.filter((l) => !def.behind?.includes(l));
  if (status === 'published') for (const locale of locales) await publish(locale);
  if (status === 'scheduled')
    for (const locale of locales)
      await invoker.run(useCases.scheduleItem, principal, {
        itemId: item.id,
        revisionId: base,
        locale,
        at: def.at!,
      });
  const latest = await invoker.run(useCases.getItem, principal, { itemId: item.id });
  return { key: def.key, item: latest.item, created: true };
}

/** The file goes in parts, as an editor's browser sends it, and is measured with the last. */
async function uploadRecording(run: Run, { key, recording }: ItemDef, load: LoadMedia) {
  const { invoker, principal } = run;
  const bytes = await load({ key, ...recording! });
  const { id, parts, partBytes } = await invoker.run(useCases.createEpisodeAudio, principal, {
    filename: recording!.filename,
    bytes: bytes.length,
  });
  for (let index = 0; index < parts; index++)
    await invoker.run(useCases.uploadEpisodeAudio, principal, {
      id,
      index,
      bytes: bytesToBase64(bytes.subarray(index * partBytes, (index + 1) * partBytes)),
    });
  return id;
}

function withRecording(document: DocumentInput, audioId: string): DocumentInput {
  if (document.type !== 'article' || document.podcast?.kind !== 'episode')
    throw new Error('a recording belongs to an episode of a podcast');
  return { ...document, podcast: { ...document.podcast, audioId } };
}

/** Saved and published in every locale while the site has no published navigation. */
async function seedNavigation(run: Run) {
  const { invoker, principal, site } = run;
  if (!site.navigation) return;
  const state = await invoker.run(useCases.getNavigation, principal, {});
  if (state.publication.length > 0) return;
  const saved = await invoker.run(useCases.updateNavigation, principal, {
    baseRevisionId: state.revisionId,
    document: site.navigation(run.refs),
  });
  for (const locale of site.locales)
    await invoker.run(useCases.publishNavigation, principal, {
      revisionId: saved.revisionId!,
      locale,
    });
  (run.created['navigation'] ??= []).push('navigation');
}

/** `work()`, with a refusal naming what the definition was making and the first issues. */
export async function named<T>(what: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const e = error as { message?: string; issues?: { path: string; message: string }[] };
    const issues = (e.issues ?? []).slice(0, 5).map((i) => `${i.path}: ${i.message}`);
    throw new Error(
      `site definition, ${what}: ${e.message ?? String(error)}${issues.length ? ` (${issues.join('; ')})` : ''}`,
      { cause: error }
    );
  }
}

/** Refs for reading a document's type, title and locales before anything exists. */
const PLACEHOLDER = '00000000-0000-4000-8000-000000000000';
const placeholderRefs: SiteRefs = {
  tier: () => PLACEHOLDER,
  media: () => PLACEHOLDER,
  person: () => PLACEHOLDER,
  group: () => PLACEHOLDER,
  section: () => PLACEHOLDER,
  podcast: () => PLACEHOLDER,
  video: () => PLACEHOLDER,
  form: () => PLACEHOLDER,
  item: () => PLACEHOLDER,
  campaign: () => PLACEHOLDER,
  pattern: () => PLACEHOLDER,
  existing: () => PLACEHOLDER,
};
