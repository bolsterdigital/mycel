// The site navigation's enhancement (ADR 036 rule 12, brief site-navigation § 2 and § 7). Without
// this module the header is complete: Menu is a native `details` whose panel holds the whole main
// menu and both calls to action (`lib/components/SiteHeader.svelte`). With it:
//
// - Menu opens the same panel content as a modal `dialog` from the inline end: showModal() makes
//   the page inert and closes on Escape, the focus starts on the close button and goes back to
//   Menu, the scroll position stays, and a page with a classic scrollbar does not shift.
// - The bar shows the longest prefix of its candidates that fits beside the logo, the first call
//   to action and Menu, measured (`fit` below, a pure function), in the order of `priority`:
//   Search, Language, the second call to action, the site's name beside a logo, then the main
//   menu's bar links in menu order. So on a narrowing screen the links leave first, then the name
//   (the link keeps it as its `aria-label`, MY-266 PR F), and Search last, and a phone keeps one
//   row (MY-266 PR D); a short later link never jumps in for a long earlier one. A candidate that
//   does not fit is `display: none`, so it is neither focusable nor in the accessibility tree;
//   it is in the panel, which always holds everything.
// - A site without a logo shows its name there, which never leaves. If it, the first call to
//   action and Menu do not fit one row, the name takes a second line first (`nameYields` below, the
//   CSS does the rest): organisations have long names, and Menu keeps its place in the row.
// - If the row still does not fit, the call to action's label takes a second line inside the button
//   (`data-tight`) when that is enough (`actionFit` below); else the call to action leaves the bar
//   for the top of the panel (`data-action-out`, MY-284), so a phone keeps the identity and Menu on
//   one row. Whole tools wrap only without JavaScript, and Menu alone where the text is so large
//   that no readable name fits beside it (`data-stacked`: the name then shows in full).
// - While the header is one row and takes at most a fifth of the viewport's height
//   (`stickyFits`), it gets `data-sticky` and the CSS keeps it at the top; its height goes to
//   `--site-sticky-block-size`, the scroll padding that keeps an anchor or the focus from sliding
//   under it (WCAG 2.4.11). Otherwise it stays in the flow. Not on scroll direction: a header that
//   hides and returns moves under the reader's eyes.
// - A link with sublinks gets a separate button that opens them, in the bar as a dropdown and in
//   the panel as a disclosure; a group is that button alone. One dropdown at a time, Escape
//   closes it and returns the focus to its button.
//
// The fallback stays until every step above has succeeded: the header gets `data-enhanced` last,
// and only then does the CSS show the bar. The words come from the page (`data-*` attributes from
// the catalogs), so this file knows no language, and every node is made with createElement and
// textContent: no innerHTML, so no Trusted Types policy is needed.
//
// A plain file in `static/`, served from the site's own origin under `script-src 'self'`, like
// `_image/lightbox.js`. Rejected: Svelte hydration of the public layout (`csr = false` keeps a
// content page free of a client framework, ADR 009), a CSS breakpoint for the bar (a long label or
// 200% text overruns it) and an observer on the outer container alone, which misses text zoom at
// an unchanged width.

/**
 * How many of the bar's candidates fit, in priority order. `costs[i]` is the width candidate `i`
 * adds to the header row, its gap included; `available` the room the logo and the tools leave.
 * Growing past the `shown` count needs `slack` pixels to spare, so a width that sits on a boundary
 * does not make a link flicker in and out; shrinking happens as soon as something no longer fits.
 * Always a prefix: a candidate that does not fit ends the bar, even if a later one would.
 */
export function fit({ costs, available, shown = 0, slack = 8 }) {
  let used = 0;
  let count = 0;
  for (const cost of costs) {
    used += cost;
    const room = count + 1 > shown ? available - slack : available;
    if (used > room) break;
    count += 1;
  }
  return count;
}

/**
 * The bar's candidates in the order they are shown, the reverse of the order in which they leave
 * for the panel (brief public-chrome-polish § Eén rij op smal): Search, Language, the second call
 * to action, the name beside a logo, the bar links. Search stays longest because it is the
 * entrance a visitor looks for in the bar; a link is a click away in the panel. The name is the
 * first of the header's own parts to go (MY-266 PR F): the logo still names the site, and the
 * link's `aria-label` keeps the name. Absent parts drop out (a site without a logo has no name
 * candidate: its name always stays, on two lines if it must, `nameYields`).
 */
export function priority({ search, languages, second, name, links = [] }) {
  return [search, languages, second, name, ...links].filter(Boolean);
}

/**
 * The width a name that stands alone gives up by taking a second line: from its width on `one` line
 * to its narrowest on `two`, but never below `floor`, where the CSS lets the row wrap instead. It
 * gives way before the first call to action does: two lines of text read as a name, a button of two
 * lines as a lack of room.
 */
export function nameYields({ one, two, floor }) {
  return one - Math.min(one, Math.max(two, floor));
}

/**
 * Where the first call to action stands when the identity and the tools leave `available` pixels for
 * the bar (negative: they overflow the row): at its `natural` width, `tight` with its label on two
 * lines inside the button when that `narrowest` width makes the row fit, else `out` of the bar, in
 * the panel, where every call to action always is (MY-284: a long label such as "Doe mee aan de
 * massaclaim" otherwise pushed Menu to a third row on a phone). Rejected: a shorter label per site,
 * which only moves the boundary to the next long word, and a line per word, which makes the header
 * as high as two rows.
 */
export function actionFit({ available, natural, narrowest }) {
  if (available >= 0) return 'natural';
  return available + natural - narrowest >= 0 ? 'tight' : 'out';
}

/**
 * Whether the header may stay at the top: one row, and at most `share` of the viewport's height,
 * so 200% text or a tall logo on a phone never leaves a band of header over the page.
 */
export function stickyFits({ oneRow, height, viewport, share = 0.2 }) {
  return oneRow && height > 0 && height <= viewport * share;
}

const SVG = 'http://www.w3.org/2000/svg';

function node(tag, className, attrs = {}) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  return el;
}

/** The three lines of the burger, drawn crossed: the close button repeats Menu's own mark. */
function burger() {
  const mark = node('span', 'site-burger', { 'aria-hidden': 'true' });
  mark.append(node('span'), node('span'), node('span'));
  return mark;
}

const px = (value) => Number.parseFloat(value) || 0;

/**
 * The width of the text in `el` on `one` line, and the narrowest that holds it on `two`: the best of
 * its breaks between words, where the wider line counts. `el` stands on one line while this reads it
 * (`data-measuring`), so every break costs a range and no layout. A single word has no break here;
 * the CSS still breaks it inside. Rejected: trying widths until the text wraps once, a layout of the
 * page for each.
 */
function textWidths(el) {
  const text = [...el.childNodes].find((child) => child.nodeType === Node.TEXT_NODE);
  if (!text) return { one: 0, two: 0 };
  const range = document.createRange();
  const width = (from, to) => {
    range.setStart(text, from);
    range.setEnd(text, to);
    return range.getBoundingClientRect().width;
  };
  const one = width(0, text.length);
  const breaks = [...text.data.matchAll(/ +/g)].map(({ index, 0: space }) =>
    Math.max(width(0, index), width(index + space.length, text.length))
  );
  return { one, two: Math.min(one, ...breaks) };
}

/**
 * The `:root` rule that carries what this module measures (the sticky header's height, the width of a
 * call to action on two lines), in a stylesheet it constructs: no `style` attribute on the page
 * (public pages carry none) and nothing for the CSP's `style-src` to refuse. Without constructable
 * stylesheets the header is never sticky, since the scroll padding could not keep the focus below
 * it. Rejected: `style` on `<html>`.
 */
let measured;
function rootRule() {
  if (measured !== undefined) return measured;
  measured = null;
  if (typeof CSSStyleSheet === 'undefined' || !('adoptedStyleSheets' in document)) return measured;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(':root {}');
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  measured = sheet.cssRules[0];
  return measured;
}

function enhance(header) {
  const details = header.querySelector('.site-menu');
  const summary = details?.querySelector('.site-menu-toggle');
  const panel = details?.querySelector('.site-panel');
  const bar = header.querySelector('.site-bar');
  const tools = header.querySelector('.site-tools');
  const identity = header.querySelector('.site-identity');
  const rtl = getComputedStyle(header).direction === 'rtl';

  // Disclosure buttons for a link's sublinks and for a group, in the panel and the bar alike.
  const toggles = [...header.querySelectorAll('[data-site-toggle]')];
  const listOf = (button) => document.getElementById(button.getAttribute('aria-controls'));
  const setOpen = (button, open) => {
    button.setAttribute('aria-expanded', String(open));
    const list = listOf(button);
    if (list) list.hidden = !open;
  };
  const dropdowns = toggles.filter((b) => bar?.contains(b));
  const closeDropdowns = (except) => {
    for (const b of dropdowns) if (b !== except) setOpen(b, false);
  };
  for (const button of toggles) {
    setOpen(button, button.getAttribute('aria-expanded') === 'true');
    button.hidden = false;
    button.addEventListener('click', () => {
      const open = button.getAttribute('aria-expanded') !== 'true';
      if (dropdowns.includes(button)) closeDropdowns(button);
      setOpen(button, open);
    });
  }
  if (bar) {
    bar.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      const open = dropdowns.find((b) => b.getAttribute('aria-expanded') === 'true');
      if (!open) return;
      setOpen(open, false);
      open.focus();
    });
    // A dropdown closes once the focus or a click leaves its item.
    bar.addEventListener('focusout', (event) => {
      const item = event.target.closest('li.site-bar-item');
      if (item && !item.contains(event.relatedTarget)) closeDropdowns();
    });
    document.addEventListener('click', (event) => {
      if (!(event.target instanceof Node) || !bar.contains(event.target)) closeDropdowns();
    });
  }

  // The panel becomes a modal dialog. It moves, it is not copied: one tree, one set of ids,
  // nothing hidden that a screen reader could still reach.
  let dialog = null;
  if (details && summary && panel) {
    const title = summary.textContent.trim();
    dialog = node('dialog', 'site-dialog', { 'aria-labelledby': 'site-dialog-title' });
    const head = node('div', 'site-dialog-head');
    const heading = node('h2', 'site-dialog-title', { id: 'site-dialog-title' });
    heading.textContent = title;
    const close = node('button', 'site-dialog-close', { type: 'button' });
    const word = node('span');
    word.textContent = header.dataset.menuClose ?? '×';
    close.append(burger(), word);
    head.append(heading, close);
    dialog.append(head, panel);
    header.append(dialog);

    close.addEventListener('click', () => dialog.close());
    // A click on the backdrop lands on the dialog itself; its content fills the box. A link to a
    // part of this page (a menu item with an anchor) only scrolls, so the dialog closes before the
    // jump and the focus goes with the jump, not back to Menu.
    let jumped = false;
    dialog.addEventListener('click', (event) => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      jumped =
        !!link?.hash && link.origin === location.origin && link.pathname === location.pathname;
      if (jumped || event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => {
      if (!jumped) summary.focus();
      jumped = false;
    });
    summary.addEventListener('click', (event) => {
      event.preventDefault();
      closeDropdowns();
      // The close button stands where Menu stood, so the cross does not jump.
      const at = summary.getBoundingClientRect();
      const end = rtl ? at.left : document.documentElement.clientWidth - at.right;
      dialog.style.setProperty('--site-opener-top', `${Math.max(0, at.top)}px`);
      dialog.style.setProperty('--site-opener-end', `${Math.max(0, end)}px`);
      // A classic scrollbar takes room the scroll lock would give back to the page, which then
      // shifts sideways; the CSS keeps that room only when there is one (`site-chrome.css`).
      const root = document.documentElement;
      root.toggleAttribute('data-site-gutter', window.innerWidth > root.clientWidth);
      dialog.showModal();
      close.focus();
    });
  }

  // The measured bar, its candidates in `priority` order.
  const second = tools?.querySelector('[data-site-candidate]');
  const search = tools?.querySelector(':scope > .site-search-link[data-site-yield]');
  const languages = tools?.querySelector(':scope > .site-languages[data-site-yield]');
  const links = bar ? [...bar.querySelectorAll(':scope > ul > li')] : [];
  const name = identity?.querySelector(':scope > [data-site-name]');
  const alone = identity?.matches('[data-site-name-only]') ? identity.querySelector('span') : null;
  const first = tools?.querySelector(':scope > .site-action:not(.secondary)');
  const candidates = priority({ search, languages, second, name, links });
  const inTools = (c) => !links.includes(c) && c !== name;
  let shown = 0;
  let pending = 0;

  function measure() {
    pending = 0;
    // Measured at natural widths: the tight state below is undone first, in the same task, so
    // nothing paints in between and the result does not depend on the state it is about to set.
    header.toggleAttribute('data-tight', false);
    header.toggleAttribute('data-action-out', false);
    header.toggleAttribute('data-stacked', false);
    // From here on the CSS stops holding the first call to action back (site-chrome.css): it
    // waited, so a header whose call to action leaves never paints with it first (MY-284).
    header.toggleAttribute('data-action-placed', true);
    header.toggleAttribute('data-measuring', true);
    const row = header.getBoundingClientRect();
    const style = getComputedStyle(header);
    const width =
      row.width -
      px(style.paddingInlineStart ?? style.paddingLeft) -
      px(style.paddingInlineEnd ?? style.paddingRight);
    const gap = px(style.columnGap);
    const toolGap = tools ? px(getComputedStyle(tools).columnGap) : 0;
    const barGap = bar ? px(getComputedStyle(bar.querySelector('ul')).columnGap) : 0;
    const nameGap = identity ? px(getComputedStyle(identity).columnGap) : 0;
    // The tools that always stay (the first call to action, Menu) at their natural width in one
    // row.
    const toolParts = tools
      ? [...tools.children].filter((c) => !candidates.includes(c) && c.getClientRects().length)
      : [];
    const toolsWidth =
      toolParts.reduce((sum, c) => sum + c.getBoundingClientRect().width, 0) +
      Math.max(0, toolParts.length - 1) * toolGap;
    const costs = candidates.map((c) => {
      const own = c.getBoundingClientRect().width;
      if (c === name) return own + nameGap;
      if (inTools(c)) return own + toolGap;
      // The first bar link brings the gap between the bar and the tools; later ones the bar's.
      return own + (c === links[0] ? gap : barGap);
    });
    // The identity is measured while a name beside a logo lies out of the flow: the logo alone. A
    // name that stands alone counts at its width on one line, so the bar's candidates leave before
    // it takes a second.
    let identityWidth = identity.getBoundingClientRect().width;
    let yields = 0;
    if (alone) {
      const { flexBasis, minWidth } = getComputedStyle(identity);
      const { one, two } = textWidths(alone);
      identityWidth = Math.max(one, px(minWidth));
      yields = nameYields({ one: identityWidth, two, floor: px(flexBasis) });
    }
    const available = width - identityWidth - gap - toolsWidth;
    // When the identity, the first call to action and Menu do not fit one row, the call to action's
    // label may take a second line inside the button (Dreamkit's phone header), if that is enough.
    // Otherwise it leaves for the panel. Its size there is the text with the button's own padding
    // and border: the button is never wider than the row, so with a long label its width says
    // nothing about the text. A fraction to spare: in a box of its exact width a label can still
    // wrap once more, by rounding.
    let place = 'natural';
    let actionSize = 0;
    if (available + yields < 0 && first) {
      const natural = first.getBoundingClientRect().width;
      const own = getComputedStyle(first);
      const around =
        px(own.paddingLeft) +
        px(own.paddingRight) +
        px(own.borderLeftWidth) +
        px(own.borderRightWidth);
      actionSize = Math.ceil(textWidths(first).two + around + 0.25);
      place = actionFit({ available: available + yields, natural, narrowest: actionSize });
    }
    header.toggleAttribute('data-measuring', false);
    const count = fit({ costs, available, shown });
    // A candidate that leaves the bar never takes the focus with it: its dropdown or language
    // list closes and the focus moves to Menu, which stays and holds the same entry (brief § 2).
    // Rejected: waiting until the focus leaves, which keeps a header that no longer fits in two
    // rows meanwhile.
    const leaving = candidates.slice(count, shown);
    if (leaving.some((c) => c.querySelector('[aria-expanded="true"]'))) closeDropdowns();
    for (const c of leaving) if (c instanceof HTMLDetailsElement) c.open = false;
    if (place === 'out') leaving.push(first);
    if (leaving.some((c) => c.contains(document.activeElement))) summary?.focus();
    shown = count;
    // Through the constructed rule and the CSS, never `first.style`: removing an inline property
    // leaves an empty `style` attribute behind, and public pages carry none.
    if (place === 'tight') rootRule()?.style.setProperty('--site-action-size', `${actionSize}px`);
    header.toggleAttribute('data-tight', place === 'tight');
    header.toggleAttribute('data-action-out', place === 'out');
    candidates.forEach((c, i) => c.toggleAttribute('data-shown', i < count));
    bar?.toggleAttribute(
      'data-shown',
      links.some((l) => l.hasAttribute('data-shown'))
    );
    stick();
  }

  // One row: every part of the header that is displayed shares a line with every other.
  function stick() {
    const parts = [identity, bar, ...(tools ? [...tools.children] : [])]
      .filter((el) => el?.getClientRects().length)
      .map((el) => el.getBoundingClientRect());
    const oneRow = Math.max(...parts.map((r) => r.top)) < Math.min(...parts.map((r) => r.bottom));
    header.toggleAttribute('data-stacked', !oneRow);
    const height = header.getBoundingClientRect().height;
    const rule = rootRule();
    const sticky = !!rule && stickyFits({ oneRow, height, viewport: window.innerHeight });
    header.toggleAttribute('data-sticky', sticky);
    if (sticky) rule.style.setProperty('--site-sticky-block-size', `${Math.ceil(height)}px`);
    else rule?.style.removeProperty('--site-sticky-block-size');
  }
  const schedule = () => {
    if (!pending) pending = requestAnimationFrame(measure);
  };

  // The room changes with the header's width, and with the size of what stands in it: text zoom
  // at an unchanged width resizes the logo's name and the tools, a loaded font every label. The
  // viewport's height alone decides the sticky share, so a window resize schedules too.
  const observer = new ResizeObserver(schedule);
  for (const el of [header, identity, ...(tools ? [...tools.children] : [])])
    if (el) observer.observe(el);
  window.addEventListener('resize', schedule);
  document.fonts?.addEventListener?.('loadingdone', schedule);
  document.fonts?.ready.then(schedule);
  measure();
  header.toggleAttribute('data-enhanced', true);
}

// Let the browser follow the fragment, including focus and history. Smooth only this
// default action: leaving the root smooth would also animate skip links and Back.
function enhanceCoverArrow() {
  const arrow = document.querySelector(
    '[data-page-transitions] a.page-cover-arrow[href="#page-content"]'
  );
  const root = document.scrollingElement;
  if (!arrow || !root) return;
  arrow.addEventListener('click', (event) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    root.setAttribute('data-cover-scroll', '');
    // The first frame can still be resolving the native fragment scroll. Keep the
    // marker through that render, then clear it even if the click was cancelled
    // or the target was already in place (neither produces a scroll event).
    requestAnimationFrame(() =>
      requestAnimationFrame(() => root.removeAttribute('data-cover-scroll'))
    );
  });
}

if (typeof document !== 'undefined') {
  enhanceCoverArrow();
  for (const header of document.querySelectorAll('.site-header[data-site-nav]')) {
    try {
      enhance(header);
    } catch (error) {
      // The native header keeps working; say why it was not enhanced.
      console.error('site navigation not enhanced', error);
    }
  }
}
