// The buttons and the count of a gallery's carousel. The list of photos is a native scroller that
// stops at each photo (`theme/blocks/gallery.css`), and that is the whole carousel without this module:
// a swipe, a wheel or the arrow keys move it, and every photo links to its larger file. With it,
// the hidden buttons under the photo appear, the count follows the photo in view however it got
// there, and the next photo is loaded before it is asked for.
//
// The scroll position is the one truth: a button scrolls, and the count is read back from where
// the list stands. The words come from the page (the buttons' text and `data-count`), so this file
// knows no language, and it writes text and attributes only: no innerHTML, no style attribute
// under the page's CSP. A plain file from the site's own origin, like `lightbox.js` beside it.
//
// Rejected: the browser's own `::scroll-button()` and `::scroll-marker`, which only Chromium has
// (December 2026) and which hold no count; moving on by itself (WCAG 2.2.2); and going on from the
// last photo to the first, which hides that the series has an end.

const calm = matchMedia('(prefers-reduced-motion: reduce)');

function enhance(gallery) {
  const list = gallery.querySelector('.gallery-list');
  const controls = gallery.querySelector('.carousel-controls');
  const slides = list ? [...list.children] : [];
  if (!controls || slides.length < 2) return;
  const [previous, next] = controls.querySelectorAll('button');
  const count = controls.querySelector('.carousel-count');
  const [shown, spoken] = count.children;

  let at = -1;
  // While a button's scroll is on its way the count already names the photo it goes to.
  let steering = false;
  let settle = 0;

  const left = (i) => slides[i].offsetLeft - slides[0].offsetLeft;
  const inView = () => Math.round(Math.abs(list.scrollLeft / left(1)));

  function show(to) {
    to = Math.min(slides.length - 1, Math.max(0, to));
    if (to === at) return;
    at = to;
    previous.setAttribute('aria-disabled', String(at === 0));
    next.setAttribute('aria-disabled', String(at === slides.length - 1));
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

  function go(to) {
    if (to < 0 || to >= slides.length || to === at) return;
    steering = true;
    show(to);
    list.scrollTo({ left: left(at), behavior: calm.matches ? 'instant' : 'smooth' });
  }

  previous.addEventListener('click', () => go(at - 1));
  next.addEventListener('click', () => go(at + 1));
  list.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: slides.length - 1 }[
      event.key
    ];
    if (to === undefined) return;
    event.preventDefault();
    if (!slides[to]) return;
    go(to);
    // From a photo's link the focus goes along, so Enter opens the photo in view.
    if (event.target !== list)
      (slides[to].querySelector('a.enlarge') ?? list).focus({ preventScroll: true });
  });
  const arrived = () => {
    steering = false;
    show(inView());
  };
  // Without `scrollend` (Safari before 26.2) a pause in the scrolling is its end. Where the event
  // exists the pause is no measure: a busy phone leaves one in the middle of a scroll.
  const ends = 'onscrollend' in window;
  if (ends) list.addEventListener('scrollend', arrived);
  list.addEventListener(
    'scroll',
    () => {
      if (!steering) show(inView());
      if (ends) return;
      clearTimeout(settle);
      settle = setTimeout(arrived, 150);
    },
    { passive: true }
  );
  // A hand on the list takes over from a button's scroll.
  for (const type of ['pointerdown', 'wheel'])
    list.addEventListener(type, () => (steering = false), { passive: true });
  // Another width moves every photo: the one in view stays in view.
  new ResizeObserver(() => {
    if (Math.abs(list.scrollLeft - left(at)) > 1)
      list.scrollTo({ left: left(at), behavior: 'instant' });
  }).observe(list);

  controls.hidden = false;
  show(inView());
}

for (const gallery of document.querySelectorAll('.gallery-carousel')) enhance(gallery);
