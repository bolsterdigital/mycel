// The buttons and the count of a gallery's carousel. The list of photos is a native scroller that
// stops at each photo (`theme/blocks/gallery.css`), and that is the whole carousel without this module:
// a swipe, a wheel or the arrow keys move it, and every photo links to its larger file. With it,
// the hidden buttons under the photo appear, the count follows the photo in view however it got
// there (`strip.js`), and the next photo is loaded before it is asked for.
//
// The words come from the page (the buttons' text and `data-count`), so this file knows no
// language, and it writes text and attributes only: no innerHTML, no style attribute under the
// page's CSP. A plain file from the site's own origin, like `lightbox.js` beside it.
//
// Rejected: the browser's own `::scroll-button()` and `::scroll-marker`, which only Chromium has
// (December 2026) and which hold no count; and moving on by itself (WCAG 2.2.2).

import { follow } from './strip.js';

function enhance(gallery) {
  const list = gallery.querySelector('.gallery-list');
  const controls = gallery.querySelector('.carousel-controls');
  const slides = list ? [...list.children] : [];
  if (!controls || slides.length < 2) return;
  const [previous, next] = controls.querySelectorAll('button');
  const count = controls.querySelector('.carousel-count');
  const [shown, spoken] = count.children;
  let at = 0;

  function show(to) {
    at = to;
    const n = String(at + 1);
    const words = count.dataset.count.replace('{n}', n).replace('{total}', String(slides.length));
    // The count is a live region: what the page came with is not written again.
    if (spoken.textContent !== words) {
      shown.textContent = `${n} / ${slides.length}`;
      spoken.textContent = words;
    }
    // Tab stops at the photo in view only. A link out of view would scroll the list back to itself.
    slides.forEach((slide, i) => {
      for (const link of slide.querySelectorAll('a')) link.tabIndex = i === at ? 0 : -1;
    });
    ahead();
  }

  /** Loads the next photo, once the one in view is there: a gallery far down stays lazy. */
  function ahead() {
    const now = slides[at].querySelector('img');
    const then = slides[at + 1]?.querySelector('img');
    if (!now || !then) return;
    if (now.naturalWidth) then.loading = 'eager';
    else now.addEventListener('load', ahead, { once: true });
  }

  const strip = follow(list, { previous, next, show });
  list.addEventListener('keydown', (event) => {
    // From a photo's link the focus goes along, so Enter opens the photo in view.
    if (strip.key(event) && event.target !== list)
      (slides[at].querySelector('a.enlarge') ?? list).focus({ preventScroll: true });
  });
  controls.hidden = false;
}

for (const gallery of document.querySelectorAll('.gallery-carousel')) enhance(gallery);
