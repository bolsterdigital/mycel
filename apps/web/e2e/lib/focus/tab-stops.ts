// The keyboard's way through a page: every stop of Tab, with what a visitor sees there. A stop has
// a ring (WCAG 2.4.7), is not wholly under a fixed bar or off the screen (2.4.11), and its ring
// stands around its words and not through them. Measured in the browser after a real Tab, because
// a ring drawn inside its element is right in the stylesheet and wrong only beside the text.
// Rejected: comparing screenshots with and without focus, which sees every ring and says nothing
// about what it crosses.
import type { Page } from '@playwright/test';

/** One keyboard focus stop, measured right after the Tab that reached it. */
export interface TabStop {
  name: string;
  /** An outline is drawn: style not `none` and a width above zero. */
  ring: boolean;
  /** Every sampled point of the control is outside the viewport or under a fixed or sticky
   *  element that is not the control's own ancestor: WCAG 2.4.11, focus not obscured. */
  hidden: boolean;
  /** The outline runs through a line of the control's own text. */
  struck: boolean;
}

/** Walk the tab order from the top of the page and measure each stop inside `within`. The walk
 *  ends when focus returns to the body or to an element it focused before; a cap keeps a page
 *  with a focus trap from looping. Stops outside `within` move the walk on but are not returned.
 *  The parts of a native date, with or without a time, share one active element; consecutive Tabs
 *  within it continue the walk.
 *  Other repeats are recognised by element identity, kept in the page between Tabs. Rejected: a key
 *  built from the markup, which two identical controls share (a page with the same call to
 *  action twice ended the walk at the second one and left the rest of the page unmeasured). */
export async function tabStops(page: Page, within = 'body'): Promise<TabStop[]> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    (window as unknown as { tabStopsSeen: WeakSet<Element> }).tabStopsSeen = new WeakSet();
    (window as unknown as { tabStopsPrevious: Element | null }).tabStopsPrevious = null;
  });
  const stops: TabStop[] = [];
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate((scope) => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const seen = (window as unknown as { tabStopsSeen: WeakSet<Element> }).tabStopsSeen;
      const state = window as unknown as { tabStopsPrevious: Element | null };
      const parted = el instanceof HTMLInputElement && /^date/.test(el.type);
      if (parted && state.tabStopsPrevious === el) return { outside: true as const };
      state.tabStopsPrevious = el;
      if (seen.has(el)) return null;
      seen.add(el);
      if (!el.closest(scope)) return { outside: true as const };
      const style = getComputedStyle(el);
      const ring = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
      const name =
        (el.textContent ?? '').trim().slice(0, 40) ||
        el.getAttribute('name') ||
        el.getAttribute('aria-label') ||
        el.tagName.toLowerCase();
      // The centre and four points just inside the corners. A point counts as hidden when it is
      // off screen or the top element there is not the control and sits in a fixed or sticky box.
      const r = el.getBoundingClientRect();
      const inset = Math.min(2, r.width / 4, r.height / 4);
      const points = [
        [r.left + r.width / 2, r.top + r.height / 2],
        [r.left + inset, r.top + inset],
        [r.right - inset, r.top + inset],
        [r.left + inset, r.bottom - inset],
        [r.right - inset, r.bottom - inset],
      ] as const;
      const pinned = (node: Element | null) => {
        for (let n = node; n && n !== el; n = n.parentElement) {
          if (n.contains(el)) return false;
          const position = getComputedStyle(n).position;
          if (position === 'fixed' || position === 'sticky') return true;
        }
        return false;
      };
      const hidden = points.every(([x, y]) => {
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return true;
        const top = document.elementFromPoint(x, y);
        return !!top && top !== el && !el.contains(top) && pinned(top);
      });
      // The outline is a band around the box, `outline-offset` away from it and inside it when that
      // is negative. Letters fill the middle two thirds of a line's box; what an ancestor in the
      // control clips away, such as words for a screen reader alone, is not there to cross. A link
      // that wraps in running text has several boxes, each with a ring of its own around it.
      const near = parseFloat(style.outlineOffset);
      const far = near + parseFloat(style.outlineWidth);
      const crosses = (line: DOMRect, parent: Element) => {
        let { left, right } = line;
        let top = line.top + line.height / 6;
        let bottom = line.bottom - line.height / 6;
        for (let n: Element | null = parent; n && n !== el; n = n.parentElement) {
          if (getComputedStyle(n).overflowX === 'visible') continue;
          const clip = n.getBoundingClientRect();
          [left, right] = [Math.max(left, clip.left), Math.min(right, clip.right)];
          [top, bottom] = [Math.max(top, clip.top), Math.min(bottom, clip.bottom)];
        }
        if (right - left <= 1 || bottom - top <= 1) return false;
        const outside =
          right <= r.left - far ||
          left >= r.right + far ||
          bottom <= r.top - far ||
          top >= r.bottom + far;
        const within =
          left >= r.left - near - 0.5 &&
          right <= r.right + near + 0.5 &&
          top >= r.top - near - 0.5 &&
          bottom <= r.bottom + near + 0.5;
        return !outside && !within;
      };
      let struck = false;
      const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      while (ring && !struck && el.getClientRects().length === 1 && texts.nextNode()) {
        range.selectNodeContents(texts.currentNode);
        const parent = texts.currentNode.parentElement!;
        struck = [...range.getClientRects()].some((line) => crosses(line, parent));
      }
      return { outside: false as const, ring, name, hidden, struck };
    }, within);
    if (!stop) break;
    if (!stop.outside)
      stops.push({ name: stop.name, ring: stop.ring, hidden: stop.hidden, struck: stop.struck });
  }
  return stops;
}

/** Each tab stop in `within` whose focus a visitor cannot see or read: a fixed or sticky bar covers
 *  it completely, or its ring runs through its own words. */
export async function focusObscuredProblems(page: Page, within = 'body'): Promise<string[]> {
  const stops = await tabStops(page, within);
  const out = stops.flatMap((stop) => [
    ...(stop.hidden ? [`focus obscured: ${stop.name}`] : []),
    ...(stop.struck ? [`focus ring through its own text: ${stop.name}`] : []),
  ]);
  if (stops.length === 0) out.push('no tab stop on the page');
  return out;
}
