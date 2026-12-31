// The lightbox: an image that opens larger is a plain link to its
// larger file (`lib/blocks/Picture.svelte`), and that is the whole feature without this module.
// With it, a click opens the file in a modal <dialog> over the page: fitted to the screen with
// room around it, its caption under it, actual size on a click with dragging or scrolling to pan.
// Dreamkit's PhotoSwipe behaviour, kept (wings-media-blocks `lightbox-config.js`), on what the
// browser already does: showModal() makes the page inert and dispatches cancel on Escape; the focus
// goes back to the link explicitly, in a carousel to the link of the photo seen last.
//
// The images of one gallery stand beside each other in the scroller the carousel on the page also
// is (`strip.js`), each with its own caption: an image moves with the finger and stops at the next
// one, and the arrows end where the series does. Only the image in view is within reach of Tab and
// a screen reader. Rejected: one image whose file changes when the finger lifts, which stands still
// under a swipe and gives a visitor nothing to see until it is over.
//
// The words come from the page (`data-lightbox-*` on the figure or gallery, from the catalogs), so
// this file knows no language. Every node is made with createElement and textContent and the
// caption is a clone of the figcaption: no innerHTML, so no Trusted Types policy is needed. Its
// stylesheet is loaded from here, so a page without an image that opens carries none of it.
//
// A plain file in `static/`, served from the site's own origin under `script-src 'self'`, like
// `_form/proof.js`. Rejected: PhotoSwipe 5 (about 70 KB of script for this, buttons set through
// innerHTML under `require-trusted-types-for`, a vendored file without a bundler) and a Vite client
// entry, which with `csr = false` needs hand-wired asset imports for one module.

import { follow } from './strip.js';

const SVG = 'http://www.w3.org/2000/svg';
// Lucide (ISC): x, chevron-left, chevron-right, zoom-in.
const ICONS = {
  close: ['M18 6 6 18', 'm6 6 12 12'],
  previous: ['m15 18-6-6 6-6'],
  next: ['m9 18 6-6-6-6'],
  zoom: ['m21 21-4.34-4.34', 'M11 8v6', 'M8 11h6'],
};

const stylesheet = document.createElement('link');
stylesheet.rel = 'stylesheet';
stylesheet.href = new URL('lightbox.css', import.meta.url).pathname;
const styled = new Promise((resolve) => {
  stylesheet.addEventListener('load', resolve, { once: true });
  stylesheet.addEventListener('error', resolve, { once: true });
});
document.head.append(stylesheet);

// The size of each image, for its place in the strip. The page names it, so an image has its room
// before its larger file is there and does not jump when that comes in. In a sheet of its own,
// because the page's CSP refuses a style attribute; a browser without one sizes by the file.
const sizes = 'adoptedStyleSheets' in document ? new CSSStyleSheet() : null;
if (sizes) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sizes];

let box = null;
let slides = [];
let index = 0;
let opener = null;
let drag = null;
let updating = false;
let transition = null;

// A single image has the name in each capture, even on a page with several galleries.
// The dialog changes in the update callback, so its native focus behaviour runs in either path.
// A thumbnail that is still loading (a lazy one, opened early) has no picture to animate: then the
// view changes at once.
function changeView(from, to, update) {
  if (updating) return;
  if (
    !from?.complete ||
    !from.naturalWidth ||
    !to ||
    transition ||
    typeof document.startViewTransition !== 'function' ||
    !matchMedia('(prefers-reduced-motion: no-preference)').matches
  ) {
    transition?.skipTransition();
    update();
    return;
  }
  const name = 'lightbox-shared-image';
  updating = true;
  from.classList.add(name);
  transition = document.startViewTransition(() => {
    to.classList.add(name);
    from.classList.remove(name);
    try {
      update();
    } finally {
      updating = false;
    }
  });
  const cleanup = () => {
    to.classList.remove(name);
    transition = null;
  };
  // A skipped animation still runs its update. Either outcome releases the temporary name.
  transition.ready.catch(() => {});
  transition.finished.then(cleanup, cleanup);
}

function galleryThumbnail(link) {
  return link.closest('[data-page-transitions] .gallery') ? link.querySelector('img') : null;
}

function node(tag, className, attrs = {}) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  return el;
}

function button(name, label) {
  const b = node('button', `lightbox-button lightbox-${name}`, { type: 'button' });
  const icon = document.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({
    viewBox: '0 0 24 24',
    width: '24',
    height: '24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  }))
    icon.setAttribute(k, v);
  if (name === 'zoom') {
    const lens = document.createElementNS(SVG, 'circle');
    for (const [k, v] of Object.entries({ cx: '11', cy: '11', r: '8' })) lens.setAttribute(k, v);
    icon.append(lens);
  }
  for (const d of ICONS[name]) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    icon.append(path);
  }
  const word = node('span', 'lightbox-word');
  word.textContent = label;
  b.append(icon, word);
  return b;
}

/** The dialog, made once per page with the words of the first group that opens it. */
function build(words) {
  const dialog = node('dialog', 'lightbox', { 'aria-label': words.dialog });
  const head = node('div', 'lightbox-head');
  const count = node('p', 'lightbox-count', { id: 'lightbox-count', 'aria-live': 'polite' });
  const zoom = button('zoom', words.zoom);
  zoom.setAttribute('aria-pressed', 'false');
  const close = button('close', words.close);
  head.append(count, zoom, close);
  // A scroller has to be within reach of a keyboard, and the count says what is in it.
  const list = node('div', 'lightbox-strip', {
    role: 'group',
    'aria-labelledby': 'lightbox-count',
  });
  const steps = node('div', 'lightbox-steps');
  const previous = button('previous', words.previous);
  const next = button('next', words.next);
  steps.append(previous, next);
  dialog.append(head, list, steps);
  document.body.append(dialog);
  const strip = follow(list, { previous, next, show });

  close.addEventListener('click', closeBox);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeBox();
  });
  zoom.addEventListener('click', () => setZoom(!zoomed()));
  // Fitted, a click on the image zooms and one beside it closes. At actual size the image fills
  // the stage and a drag captures the pointer there, so any click on the stage that did not end
  // a drag goes back to fitted; only the space around it still closes. A click that just misses a
  // button in its row, or on a caption, does nothing.
  dialog.addEventListener('click', (event) => {
    const { stage, img } = slides[index];
    const moved = drag?.moved;
    drag = null;
    if (moved) return;
    const photo = event.target === img;
    if (zoomed() && (photo || event.target === stage)) setZoom(false);
    else if (photo) zoom.hidden || setZoom(true, event);
    else if (!event.target.closest('.lightbox-head, .lightbox-steps, .lightbox-caption'))
      closeBox();
  });
  // On the document: Safari gives a button no focus from a click, and the keys then come from there.
  document.addEventListener('keydown', (event) => {
    if (dialog.open && slides.length > 1 && !zoomed()) strip.key(event);
  });
  // Dragging pans an image at actual size with a mouse; a finger scrolls the stage natively.
  list.addEventListener('pointerdown', (event) => {
    const { stage } = slides[index];
    if (event.pointerType !== 'mouse' || !zoomed() || !stage.contains(event.target)) return;
    drag = { x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop };
    stage.setPointerCapture(event.pointerId);
  });
  list.addEventListener('pointermove', (event) => {
    const { stage } = slides[index];
    if (!drag || !stage.hasPointerCapture(event.pointerId)) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    stage.scrollLeft = drag.left - dx;
    stage.scrollTop = drag.top - dy;
  });
  // Pinched larger by the browser, one finger looks around in the photo instead of turning to the
  // next: the stylesheet stops the strip, as it does at actual size.
  const pinch = () => dialog.classList.toggle('pinched', window.visualViewport?.scale > 1.01);
  window.visualViewport?.addEventListener('resize', pinch);
  pinch();
  window.addEventListener('resize', () => dialog.open && fit());
  return { dialog, count, close, list, steps, strip, zoom };
}

const zoomed = () => box.dialog.classList.contains('zoomed');

/** The list of a carousel, which shows one photo at a time and so follows the dialog. */
function carouselOf(link) {
  return link.closest('.gallery-carousel')?.querySelector('.gallery-list') ?? null;
}

function closeBox() {
  const { dialog, list } = box;
  const { link, img } = slides[index];
  // A different slide or a panned image cannot match the thumbnail that regains focus.
  const thumbnail = opener === link && !zoomed() ? galleryThumbnail(opener) : null;
  changeView(img, thumbnail, () => {
    dialog.close();
    setZoom(false);
    list.replaceChildren();
    const back = opener;
    opener = null;
    const carousel = back && carouselOf(back);
    // Only the list moves, not the page. Its script reads the photo in view from where it stands.
    if (carousel) {
      const left = back.closest('li').offsetLeft - carousel.firstElementChild.offsetLeft;
      carousel.scrollTo({ left, behavior: 'instant' });
    }
    back?.focus({ preventScroll: Boolean(carousel) });
  });
}

/** What depends on the room there is: a caption that scrolls is a tab stop, and the zoom button is
 *  there only where actual size is larger than the fitted image. */
function fit() {
  const { list, zoom } = box;
  const { img, width, caption } = slides[index];
  if (caption) caption.tabIndex = caption.scrollHeight > caption.clientHeight ? 0 : -1;
  if (zoomed()) return;
  const whole = img.getBoundingClientRect().width >= width - 1;
  // A button that goes takes the focus with it, and with that the arrow keys.
  if (whole && document.activeElement === zoom) list.focus({ preventScroll: true });
  zoom.hidden = whole;
}

function setZoom(on, at) {
  const { dialog, list, zoom } = box;
  const { stage, img } = slides[index];
  const before = img.getBoundingClientRect();
  dialog.classList.toggle('zoomed', on);
  zoom.setAttribute('aria-pressed', String(on));
  // Whichever of the two scrolls is a tab stop.
  stage.tabIndex = on ? 0 : -1;
  list.tabIndex = on || slides.length < 2 ? -1 : 0;
  if (!on) {
    fit();
    return;
  }
  // Keep the point under the pointer under it; from the button, the middle.
  const fx = at ? (at.clientX - before.left) / before.width : 0.5;
  const fy = at ? (at.clientY - before.top) / before.height : 0.5;
  const after = img.getBoundingClientRect();
  const view = stage.getBoundingClientRect();
  stage.scrollLeft = after.width * fx - (at ? at.clientX - view.left : view.width / 2);
  stage.scrollTop = after.height * fy - (at ? at.clientY - view.top : view.height / 2);
}

/** The photo at `at` is in view, or the strip is on its way there for a button. */
function show(at) {
  const { list, count, steps } = box;
  setZoom(false);
  // A link in a caption that leaves takes the focus with it, and with that the arrow keys.
  if (at !== index && slides[index].slide.contains(document.activeElement))
    list.focus({ preventScroll: true });
  index = at;
  slides.forEach(({ slide }, i) => (slide.inert = i !== at));
  const many = slides.length > 1;
  steps.hidden = !many;
  count.textContent = many
    ? box.words.count.replace('{n}', String(at + 1)).replace('{total}', String(slides.length))
    : '';
  const { link } = slides[at];
  if (carouselOf(link)) {
    opener = link;
    // Out of view it is lazy still, and closing shows it.
    link.querySelector('img').loading = 'eager';
  }
  fit();
  load(at);
}

/** Loads the photo in view and its neighbours, so a swipe never brings in an empty place: first the
 *  file the page has for each, then the larger ones, one after the other so they do not share the
 *  network. The others of a long gallery wait until a visitor is near them. */
async function load(at) {
  const here = slides[at];
  const near = [here, slides[at + 1], slides[at - 1]].filter(Boolean);
  for (const { img } of near) img.loading = 'eager';
  for (const slide of near) {
    await enlarge(slide);
    if (slides[index] !== here || !box.dialog.open) return;
  }
}

/** Puts the larger file in place once it is there; until then the page's own file is. */
function enlarge(slide) {
  if (!slide.large) {
    const file = new Image();
    file.src = slide.src;
    if (!slide.thumb) slide.img.src = slide.src;
    // Decoded first: a file that is only loaded leaves an empty frame when it takes the place.
    slide.large = file.decode().then(
      () => slide.thumb && (slide.img.src = slide.src),
      () => {}
    );
  }
  return slide.large;
}

/** One photo of the strip: the stage it stands on, which pans it at actual size, and its caption. */
function slideOf(link) {
  const own = link.querySelector('img');
  const src = link.href;
  const width = Number(link.dataset.width) || own?.naturalWidth || 1;
  const height = Number(link.dataset.height) || own?.naturalHeight || 1;
  const thumb = own?.currentSrc ?? '';
  const slide = node('div', 'lightbox-slide');
  const stage = node('div', 'lightbox-stage');
  const img = node('img', 'lightbox-image waiting', {
    decoding: 'async',
    loading: 'lazy',
    width,
    height,
  });
  img.alt = own?.alt ?? '';
  img.addEventListener('load', () => img.classList.remove('waiting'), { once: true });
  if (thumb) img.src = thumb;
  stage.append(img);
  slide.append(stage);
  const words = link.closest('figure')?.querySelector('figcaption');
  const caption = words ? node('div', 'lightbox-caption') : null;
  if (caption) {
    caption.append(...[...words.childNodes].map((n) => n.cloneNode(true)));
    slide.append(caption);
  }
  return { link, src, width, height, thumb, slide, stage, img, caption };
}

async function open(link) {
  const group = link.closest('[data-lightbox]');
  const d = group.dataset;
  const words = {
    dialog: d.lightbox,
    close: d.lightboxClose,
    previous: d.lightboxPrevious,
    next: d.lightboxNext,
    zoom: d.lightboxZoom,
    count: d.lightboxCount,
  };
  await styled;
  if (updating || box?.dialog.open) return;
  if (!box) box = build(words);
  box.words = words;
  const links = [...group.querySelectorAll('a.enlarge')];
  slides = links.map(slideOf);
  index = Math.max(0, links.indexOf(link));
  sizes?.replaceSync(
    slides
      .map(
        ({ width, height }, i) =>
          `.lightbox-slide:nth-child(${i + 1}) { --photo-width: ${width}; --photo-height: ${height} }`
      )
      .join('\n')
  );
  box.list.replaceChildren(...slides.map(({ slide }) => slide));
  // The strip already stands at its photo when the animation looks where that is.
  changeView(galleryThumbnail(link), slides[index].img, () => {
    opener = link;
    box.dialog.showModal();
    box.close.focus();
    box.strip.stand(index);
  });
}

document.addEventListener('click', (event) => {
  const link = event.target instanceof Element ? event.target.closest('a.enlarge') : null;
  if (!link || !link.closest('[data-lightbox]')) return;
  // A modified or middle click keeps doing what a link does: a new tab, a download.
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  open(link);
});
