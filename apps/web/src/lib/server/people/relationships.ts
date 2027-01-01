// Picker choices retain assigned records outside the first page; rejected: dropping unseen authors on save.
import { registrationChoices } from '../events/registration.js';
import {
  useCases,
  MAX_PAGE_SIZE,
  isUuid,
  pickAny,
  type ContentDocument,
  type Principal,
  type Section,
} from '@mycel/core';
import { runtime } from '../runtime.js';
import { orNull } from '../admin/admin-actions.js';
import { withAssigned } from '../content/content-admin.js';
import { postedMedia } from '../content/content-blocks.js';
import { dossiersOf } from '../content/dossier-choices.js';
import { episodeAudioOf } from '../content/podcast/episode-audio.js';
import { podcastChoices } from '../content/podcast/panel.js';
/** Resolve picker choices under the operator's tenant, including a failed post's selections. */
export async function relationshipChoices(
  principal: Principal,
  defaultLocale: string,
  article: boolean,
  authorIds: string[],
  sectionIds: string[]
) {
  const { invoker } = runtime();
  const author = (a: {
    id: string;
    name: string;
  }): { id: string; name: string; absent?: true } => ({
    id: a.id,
    name: a.name,
  });
  const section = (s: Section) => ({
    id: s.id,
    title: pickAny(s.title, defaultLocale) ?? s.slug,
  });
  const [authors, sections] = article
    ? await Promise.all([
        // An organisation is never an author (ADR 031, 2026-11-16): the page holds people only,
        // and an assigned organisation still shows, so the save names the refusal.
        invoker
          .run(useCases.listPeople, principal, { limit: MAX_PAGE_SIZE, kind: 'person' })
          .then(({ people }) =>
            withAssigned(
              authorIds,
              people.map(author),
              async (authorId) => {
                const a = isUuid(authorId)
                  ? await orNull(invoker.run(useCases.getPerson, principal, { personId: authorId }))
                  : null;
                return a && author(a);
              },
              // An erased person's id stays in the article (ADR 034 rule 3): kept, marked absent.
              (id) => ({ id, name: id, absent: true as const })
            )
          ),
        invoker
          .run(useCases.listSections, principal, { limit: MAX_PAGE_SIZE })
          .then(({ sections }) =>
            withAssigned(
              sectionIds,
              sections.map(section),
              async (sectionId) => {
                const s = isUuid(sectionId)
                  ? await orNull(invoker.run(useCases.getSection, principal, { sectionId }))
                  : null;
                return s && section(s);
              },
              (id) => ({ id, title: id })
            )
          ),
      ])
    : [[], []];
  return { authors, sections };
}

/**
 * The choices of a form that comes back, from what it posted: authors, sections, dossiers and the
 * files it chose, so the screen shows the same picks again.
 */
export async function postedChoices(
  principal: Principal,
  defaultLocale: string,
  doc: ContentDocument,
  values: Readonly<Record<string, unknown>>
) {
  const { authorIds, sectionId, alsoSectionIds, dossierIds } = values;
  const ids = (x: unknown) => (Array.isArray(x) ? (x as string[]) : []);
  const first = typeof sectionId === 'string' && sectionId ? [sectionId] : [];
  const [relations, dossiers, media] = await Promise.all([
    relationshipChoices(
      principal,
      defaultLocale,
      doc.type === 'article',
      [...new Set(ids(authorIds))],
      [...new Set([...first, ...ids(alsoSectionIds)])]
    ),
    dossiersOf(principal, defaultLocale, doc, dossierIds),
    postedMedia(principal, doc, values),
  ]);
  return { ...relations, dossiers, media };
}

async function employerChoices(principal: Principal, assigned?: string) {
  const { invoker } = runtime();
  const { people } = await invoker.run(useCases.listPeople, principal, {
    kind: 'organisation',
    limit: MAX_PAGE_SIZE,
  });
  const choice = ({ id, name }: { id: string; name: string }) => ({ id, name });
  return withAssigned(
    assigned ? [assigned] : [],
    people.map(choice),
    async (personId) => {
      const org = await orNull(invoker.run(useCases.getPerson, principal, { personId }));
      return org && choice(org);
    },
    (id) => ({ id, name: id })
  );
}

export async function editorRelationships(
  principal: Principal,
  locale: string,
  doc: ContentDocument
) {
  const article = doc.type === 'article' ? doc : null;
  const relations = await relationshipChoices(
    principal,
    locale,
    !!article,
    article?.authorIds ?? [],
    article?.sectionIds ?? []
  );
  const organisations =
    doc.type === 'page' && doc.profile === 'vacancy'
      ? await employerChoices(principal, doc.vacancy?.organisationId)
      : [];
  const vacancyFacets =
    doc.type === 'page' && doc.profile === 'vacancy'
      ? (await runtime().invoker.run(useCases.getSiteGeneral, principal, {})).value.vacancyFacets
      : undefined;
  const podcasts = {
    choices: await podcastChoices(principal, locale, doc),
    audio: await episodeAudioOf(runtime().invoker, principal, doc),
  };
  const registration = await registrationChoices(principal, locale, doc);
  return { ...relations, organisations, vacancyFacets, podcasts, registration };
}
