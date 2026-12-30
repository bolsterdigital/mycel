// Asking for a crop and taking it, for the header and card image of a document and for a person's
// portrait. The two differ in what a proposal is tied to and in who writes it (ADR 021), so each
// route names its own use cases; what is offered, what a page shows and how a refusal reads is
// shared here. A link stands on a screen only where core would accept the question: the same
// `framingSource` and `portraitSource` decide both.
// Rejected: a task of the text page (`content/[itemId]/assist`), whose gate asks the consent for
// texts, and a button that posts from the edit form, which would leave typed work behind.
import {
  FramingResult,
  can,
  framingSource,
  portraitSource,
  useCases,
  type ContentDocument,
  type FramingLayout,
  type FramingSource,
  type ImagePlacement,
  type Invoker,
  type Person,
  type Principal,
  type SuggestionView,
  type UseCaseError,
} from '@mycel/core';
import { error, type RequestEvent } from '@sveltejs/kit';
import type { z } from 'zod';
import { langOf, ui, type UiKey } from '../../../../i18n/index.js';
import type { MediaChoice } from '../../../admin/media-choice.js';
import { mediaById } from '../../content/content-blocks.js';
import { refusalOf, refuse } from '../../http/refuse.js';
import { loaded } from '../admin-actions.js';

type Suggestion = z.infer<typeof SuggestionView>;

/** The processor of images this member may use here, or null without the consent of the site. */
async function cropProcessor(invoker: Invoker, principal: Principal): Promise<string | null> {
  if (!principal.entitlements['ai.assist']) return null;
  if (!(['ai:assist', 'content:write', 'media:read'] as const).every((c) => can(principal, c)))
    return null;
  const { vision } = await invoker.run(useCases.getAssistSettings, principal, {});
  return vision.provider && vision.consentedProvider === vision.provider ? vision.provider : null;
}

/** Whether a place has a public image that it crops. */
async function croppable(invoker: Invoker, principal: Principal, source: FramingSource) {
  if (!source.ok) return false;
  try {
    const media = await invoker.run(useCases.getMedia, principal, { id: source.mediaId });
    return media.kind === 'image' && media.access === 'public';
  } catch (e) {
    // In the trash or gone: nothing to ask, and no reason to refuse the edit screen.
    if (refusalOf(e).code === 'not_found') return false;
    throw e;
  }
}

/** Where to ask for a crop of a document's images, per place that can have one. */
export async function cropLinksOf(
  invoker: Invoker,
  principal: Principal,
  tenant: string,
  itemId: string,
  doc: ContentDocument
): Promise<{ hero?: string; featured?: string }> {
  if (doc.access.level !== 'public' || !(await cropProcessor(invoker, principal))) return {};
  const links: { hero?: string; featured?: string } = {};
  for (const place of ['hero', 'featured'] as const)
    if (await croppable(invoker, principal, framingSource(doc, place)))
      links[place] = `/admin/${tenant}/content/${itemId}/assist/crop?place=${place}`;
  return links;
}

/** The same for a person's portrait; undefined where no crop can be asked for. */
export async function cropLinkOf(
  invoker: Invoker,
  principal: Principal,
  tenant: string,
  person: Pick<Person, 'id' | 'kind' | 'imageId'>
): Promise<string | undefined> {
  const source = portraitSource(person);
  if (!source.ok || !(await cropProcessor(invoker, principal))) return undefined;
  return (await croppable(invoker, principal, source))
    ? `/admin/${tenant}/people/${person.id}/crop`
    : undefined;
}

/** What the crop page shows. */
export interface CropPage {
  media: MediaChoice;
  layout: FramingLayout;
  provider: string;
  /** How the image is framed now. */
  now: ImagePlacement | undefined;
  /** The state of the proposal in the address; null before one was asked for. */
  status: Suggestion['status'] | 'stale' | null;
  suggestionId: string | null;
  proposal: ImagePlacement | null;
}

/**
 * The page's data for one image, or an error page that says why there is none. `belongs` refuses
 * a proposal of another subject, `current` tells one whose image or revision was replaced.
 */
export async function cropPage(
  event: Pick<RequestEvent, 'locals' | 'url'>,
  invoker: Invoker,
  principal: Principal,
  subject: {
    source: FramingSource;
    open: boolean;
    now: ImagePlacement | undefined;
    belongs: (suggestion: Suggestion) => boolean;
    current: (suggestion: Suggestion) => boolean;
  }
): Promise<CropPage> {
  const { source, now } = subject;
  const provider = await cropProcessor(invoker, principal);
  const t = ui(langOf(event.locals));
  if (!provider) error(403, t('admin.assist.error.disabled'));
  if (!source.ok || !subject.open || !(await croppable(invoker, principal, source)))
    error(400, t('admin.assist.error.crop'));
  const suggestion = await readSuggestion(
    invoker,
    principal,
    event.url.searchParams.get('suggestion'),
    subject.belongs
  );
  const status = suggestion && (subject.current(suggestion) ? suggestion.status : 'stale');
  const framing =
    status === 'ready' && suggestion?.value
      ? FramingResult.parse(JSON.parse(suggestion.value))
      : null;
  return {
    media: (await mediaById(principal, [source.mediaId]))[0]!,
    layout: source.layout,
    provider,
    now: now?.mediaId === source.mediaId ? now : undefined,
    status,
    suggestionId: suggestion?.id ?? null,
    proposal: framing && { mediaId: source.mediaId, ...framing },
  };
}

/** The crop proposal with this id when it is about this subject; an error page when it is not. */
export async function readSuggestion(
  invoker: Invoker,
  principal: Principal,
  id: string | null,
  belongs: (suggestion: Suggestion) => boolean
): Promise<Suggestion | null> {
  if (!id) return null;
  const suggestion = await loaded(
    invoker.run(useCases.getSuggestion, principal, { suggestionId: id })
  );
  if (suggestion.task !== 'framing' || !belongs(suggestion)) refuse(404);
  return suggestion;
}

/** The status and the sentence for a refused question or acceptance. */
export function cropFailure(e: UseCaseError): { status: number; problem: UiKey } {
  switch (e.code) {
    case 'conflict':
      return { status: 409, problem: 'admin.assist.stale' };
    case 'limit_exceeded':
      return { status: 403, problem: 'admin.assist.error.limit_exceeded' };
    case 'forbidden':
    case 'suspended':
      return { status: 403, problem: 'admin.assist.error.forbidden' };
    case 'not_found':
      return { status: 404, problem: 'admin.assist.error.not_found' };
    default:
      return { status: 400, problem: 'admin.assist.error.crop' };
  }
}
