// Native assistance consent mapping is shared with its regression proof using real use cases.
// Rejected: testing core alone, which cannot catch a front substituting a different provider.
import {
  can,
  headlineSource,
  leadCandidates,
  sectionLead,
  useCases,
  UseCaseError,
  type ContentDocument,
  type Invoker,
  type Principal,
} from '@mycel/core';

/**
 * What the edit screen offers (ADR 021): assistance at all, for a member who may ask and write on
 * a site that consented to its processor, a lead from an article's own prose, and a headline and
 * a section from its own lead, all in the working locale.
 */
export async function editAssist(
  invoker: Invoker,
  principal: Principal,
  type: string,
  doc: ContentDocument,
  work: string,
  /** How many sections the site has; a section proposal needs a choice of at least two. */
  sectionCount = 0
) {
  const settings =
    can(principal, 'ai:assist') && can(principal, 'content:write')
      ? await invoker.run(useCases.getAssistSettings, principal, {})
      : null;
  const assistEnabled = !!(
    settings?.enabled &&
    settings.provider &&
    settings.consentedProvider === settings.provider &&
    principal.entitlements['ai.assist'] &&
    (doc.access.level === 'public' || settings.allowRestricted)
  );
  const article = assistEnabled && type === 'article';
  /** The task a field offers from the article itself, keyed by the field's translation target. */
  const ownAssist: Partial<Record<string, 'lead' | 'headline' | 'section'>> = {
    ...(article && leadCandidates(doc, work).length > 0 ? { lead: 'lead' as const } : {}),
    ...(article && headlineSource(doc, work).ok ? { title: 'headline' as const } : {}),
    ...(article && sectionCount > 1 && sectionLead(doc, work).ok
      ? { sectionId: 'section' as const }
      : {}),
  };
  return { assistEnabled, ownAssist };
}

export async function saveAssistSettings(invoker: Invoker, principal: Principal, data: FormData) {
  const current = await invoker.run(useCases.getAssistSettings, principal, {});
  const enabled = data.get('enabled') === 'on';
  const provider = data.get('provider');
  const allowRestricted = data.get('allowRestricted') === 'on';
  if (enabled && (!principal.entitlements['ai.assist'] || !current.provider))
    return { status: 403, problem: 'unavailable', enabled, allowRestricted };
  if (enabled && data.get('consent') !== 'on')
    return { status: 400, problem: 'consent', enabled, allowRestricted };
  if (enabled && (typeof provider !== 'string' || provider !== current.provider))
    return { status: 400, problem: 'provider', enabled, allowRestricted };
  try {
    await invoker.run(useCases.updateAssistSettings, principal, {
      enabled,
      allowRestricted: enabled && allowRestricted,
      consentedProvider: enabled && typeof provider === 'string' ? provider : null,
    });
  } catch (e) {
    if (!(e instanceof UseCaseError)) throw e;
    return {
      status: e.code === 'forbidden' ? 403 : 400,
      problem: 'invalid',
      enabled,
      allowRestricted,
    };
  }
  return null;
}

/** Consent to the processor of images, or its withdrawal; the form names the one it showed. */
export async function saveImageConsent(invoker: Invoker, principal: Principal, data: FormData) {
  const { vision } = await invoker.run(useCases.getAssistSettings, principal, {});
  const provider = data.get('provider');
  const consent = data.get('consent') === 'on';
  if (consent && !principal.entitlements['ai.assist'])
    return { status: 403, problem: 'unavailable' };
  if (consent && (typeof provider !== 'string' || provider !== vision.provider))
    return { status: 400, problem: 'provider' };
  try {
    await invoker.run(useCases.updateVisionConsent, principal, {
      consentedProvider: consent ? vision.provider : null,
    });
  } catch (e) {
    if (!(e instanceof UseCaseError)) throw e;
    return { status: e.code === 'forbidden' ? 403 : 400, problem: 'invalid' };
  }
  return null;
}
