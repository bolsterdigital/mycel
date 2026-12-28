// Validate the measured document, not a separate successful health request. The browser adapter
// supplies facts from the same navigation as Lighthouse; a 200 alone proves neither identity nor
// complete resources. Rejected: trusting a high score from a login, redirect or empty page.
// Three route kinds: a public indexable page (`indexable`), a public `noindex` page with a public
// cache (`publicNoindex`, the search results), and otherwise a private admin page. A contract that
// declares neither public kind gets the admin rules, so a forgotten flag is the strict case.
const normalize = (text) => text.replace(/\s+/gu, ' ').trim();
const proseText = (node) =>
  node.text ?? (node.content ?? []).map(proseText).filter(Boolean).join(' ');

// Resolve expectations from the seeded revision, never from the measured editor itself.
export function writerExpectation(document, locale) {
  return document.blocks.map((block) => ({
    id: block.id,
    type: block.type,
    ...(block.type === 'rich-text'
      ? { text: normalize(proseText(block.props.content[locale])) }
      : {}),
  }));
}

export function validateIdentity(expected, facts) {
  const reasons = [];
  if (facts.url !== expected.url) reasons.push('final-url');
  if (facts.status !== 200) reasons.push('http-status');
  if (facts.locale !== expected.locale) reasons.push('locale');
  if (!facts.csp) reasons.push('missing-production-csp');
  if (!facts.title?.includes(expected.title)) reasons.push('title');
  // A public page, indexable or not, is the visitor's page: its media, font and theme load.
  if (expected.indexable || expected.publicNoindex) {
    if (facts.images < expected.minImages || facts.brokenImages) reasons.push('images');
    if (!facts.fonts?.includes(expected.font)) reasons.push('font');
    if (!facts.themeStylesheet) reasons.push('theme');
    if (expected.announcement && !facts.announcement) reasons.push('announcement');
  }
  if (expected.publicNoindex) {
    // A search results page: no content of its own, so it says noindex and points at the empty
    // form, yet a visitor's answer is public and cached like content. Its proof of identity is
    // the declared number of results, not words or a form.
    if (!facts.noindex) reasons.push('missing-noindex');
    if (facts.privateCache) reasons.push('unexpected-private-cache');
    if (!facts.canonical?.endsWith(expected.canonicalSuffix)) reasons.push('canonical');
    if (!(facts.results >= expected.minResults)) reasons.push('empty-results');
  } else if (expected.indexable) {
    if (facts.noindex) reasons.push('unexpected-noindex');
    if (!facts.canonical?.endsWith(expected.canonicalSuffix)) reasons.push('canonical');
    if (facts.words < (expected.minWords ?? 1)) reasons.push('empty-content');
    if (typeof expected.form === 'boolean' && facts.form !== expected.form) reasons.push('form');
    if (typeof expected.hero === 'boolean' && facts.hero !== expected.hero) reasons.push('hero');
    if (expected.wideHeader && !facts.wideHeader) reasons.push('wide-header');
    if (expected.minProseBlocks && !(facts.proseBlocks >= expected.minProseBlocks))
      reasons.push('prose-blocks');
    if (expected.closingProse && !facts.closingProse) reasons.push('closing-prose');
    if (expected.article && (!facts.h2 || !facts.ul || !facts.ol || !facts.quote || !facts.link))
      reasons.push('article-structure');
  } else {
    if (!facts.noindex) reasons.push('admin-noindex');
    if (!facts.privateCache) reasons.push('admin-private-cache');
    if (facts.siteName !== 'Probe') reasons.push('tenant');
    if (!facts.authenticated) reasons.push('authentication');
    if (expected.populated && !facts.populated) reasons.push('empty-list');
    if (expected.writer && !facts.writer) reasons.push('writer');
    if (expected.item && !expected.writer && !facts.itemText) reasons.push('wrong-item');
    if (expected.writerBlocks) {
      if (JSON.stringify(facts.writerBlocks) !== JSON.stringify(expected.writerBlocks))
        reasons.push('wrong-item');
      if (!facts.writerBlocks?.some((block) => block.type === 'rich-text' && block.text?.trim()))
        reasons.push('empty-editor');
    }
  }
  // An explicit integration expectation cannot be improved away by suppressing its request.
  for (const path of expected.requiredRequests ?? [])
    if (!facts.requests?.some((url) => url.includes(path))) reasons.push(`missing-request:${path}`);
  if (facts.failedRequests?.length) reasons.push('failed-request');
  if (facts.foreignRequests?.length) reasons.push('foreign-request');
  if (facts.pageErrors?.length) reasons.push('page-error');
  return {
    valid: reasons.length === 0,
    reasons,
    noindex: facts.noindex,
    privateCache: facts.privateCache,
    functionalFailures: reasons.filter((reason) =>
      [
        'admin-noindex',
        'admin-private-cache',
        'missing-noindex',
        'foreign-request',
        'page-error',
      ].includes(reason)
    ),
  };
}
