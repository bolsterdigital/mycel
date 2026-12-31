// A series of photos to walk through: a native sideways scroller that stops at each photo
// (`scroll-snap-type`, in the stylesheet of its user). The browser moves it for a finger, a wheel or
// a trackpad, with its own weight and its own end; this module knows which photo is in view and
// moves the list for a button or a key. The carousel on the page (`carousel.js`) and the enlarged
// photos (`lightbox.js`) are both such a list, so the same gesture does the same in either.
//
// The scroll position is the one truth: a button scrolls, and the photo in view is read back from
// where the list stands. A plain file from the site's own origin, like the two that import it.
//
// Rejected: a photo that a script moves behind the finger, which rebuilds weight and bounce and
// still feels unlike the page around it; a copy of this per user, because the hard cases (a button
// against a finger, a scroll without an end event, a screen that turns) are the same; and going on
// from the last photo to the first, which hides that the series has an end.

const calm = matchMedia('(prefers-reduced-motion: reduce)');

/**
 * Follows the photos in `list`, which are its children, and calls `show(at)` with the place of the
 * photo in view each time that is another one. `previous` and `next` slide the list, and keep the
 * focus at either end. What comes back:
 * - `key(event)` slides for the arrow keys, Home and End, and says whether there was a photo there;
 * - `stand(at)` has a photo in view at once, in a list that was just filled.
 */
export function follow(list, { previous, next, show }) {
  const slides = list.children;
  let at = -1;
  // From one photo to the next, when the list was last read.
  let step = 0;
  // While a button's scroll is on its way `at` already is the photo it goes to. A number, because
  // Safari 26.0 stops that scroll when a photo loads: how many times it may still set out.
  let steering = 0;
  let settle = 0;

  const left = (i) => slides[i].offsetLeft - slides[0].offsetLeft;
  const stride = () => (slides.length > 1 ? left(1) : 0);
  const nearest = () => Math.round(Math.abs(list.scrollLeft / step));

  function name(to) {
    to = Math.min(slides.length - 1, Math.max(0, to));
    if (to === at) return;
    at = to;
    previous.setAttribute('aria-disabled', String(at === 0));
    next.setAttribute('aria-disabled', String(at === slides.length - 1));
    show(at);
  }

  /** Has the photo stand in view, without a slide. */
  function place() {
    step = stride();
    list.scrollTo({ left: left(at), behavior: 'instant' });
  }

  /**
   * The photo in view, from where the list stands; a list out of sight stands nowhere. Where the
   * photos lie at another distance than before, the screen turned or the text grew: nobody
   * scrolled, so the photo in view stays that one. Safari 26.0 would name another for a moment.
   */
  function read() {
    const now = stride();
    if (!now) return;
    if (at >= 0 && now !== step) return place();
    step = now;
    name(nearest());
  }

  const slide = () =>
    list.scrollTo({ left: left(at), behavior: calm.matches ? 'instant' : 'smooth' });

  function go(to) {
    if (to < 0 || to >= slides.length || to === at) return false;
    steering = 2;
    name(to);
    slide();
    return true;
  }

  function stand(to) {
    steering = 0;
    at = -1;
    name(to);
    place();
  }

  function key(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: slides.length - 1 }[
      event.key
    ];
    if (to === undefined) return false;
    event.preventDefault();
    return go(to);
  }

  previous.addEventListener('click', () => go(at - 1));
  next.addEventListener('click', () => go(at + 1));
  const arrived = () => {
    if (steering && slides[at] && nearest() !== at) {
      if (--steering) return slide();
      place();
    }
    steering = 0;
    read();
  };
  // Without `scrollend` (Safari before 26.2) a pause in the scrolling is its end. Where the event
  // exists the pause is no measure: a busy phone leaves one in the middle of a scroll.
  const ends = 'onscrollend' in window;
  if (ends) list.addEventListener('scrollend', arrived);
  list.addEventListener(
    'scroll',
    () => {
      if (!steering) read();
      if (ends) return;
      clearTimeout(settle);
      settle = setTimeout(arrived, 150);
    },
    { passive: true }
  );
  // A hand on the list takes over from a button's scroll.
  for (const type of ['pointerdown', 'wheel'])
    list.addEventListener(type, () => (steering = 0), { passive: true });
  new ResizeObserver(read).observe(list);

  read();
  return { key, stand };
}
