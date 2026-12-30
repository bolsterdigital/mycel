// Dragging a photo of the grid to another place: what the pointer does between the press and the
// drop. The order changes on the server, by the `arrange` action the tile's menu posts to (its step
// `to`), so what is typed, the languages not on the screen and the focus move along. Until that
// form is back the tiles only show their places, by the rule the server orders with (`placeAfter`):
// the document keeps its order.
//
// With a mouse the photo is the handle. A finger or a pen scrolls the page there, so those take the
// grip in its corner, the one place that keeps the page still (`touch-action`, photo-grid.css). A
// press that does not travel stays a click on the photo. All of it is an addition for a pointer:
// the menu moves a photo without dragging (WCAG 2.5.7), and is the way with a keyboard, a switch or
// a screen reader.
//
// Rejected: HTML drag and drop (none on touch, and a drag of files is block-drop.js's), renumbering
// the fields here (a second way to rearrange a form, which leaves behind the languages the form does
// not show), and a long press on the photo, which is slow and where the browser has a menu itself.
import { placeAfter } from '#lib/editor/block-form.js';

export interface Place {
  x: number;
  y: number;
}

/** A press that travels this many pixels is a drag. */
const SLACK = 6;
/** This close to the top or the bottom of the window a drag scrolls the page, faster further out. */
const EDGE = 80;
const PER_MS = 0.8;

const apart = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y);

/** The place a tile hangs over: the one whose corner is nearest to its own. */
export const nearest = (places: readonly Place[], tile: Place): number =>
  places.reduce(
    (best, place, i) => (apart(place, tile) < apart(places[best]!, tile) ? i : best),
    0
  );

/** A photo that is held: from the press, and as a drag once it travelled. */
interface Hold {
  pointer: number;
  index: number;
  /** Where on the page it was pressed, and where in the window the pointer is now. */
  from: Place;
  at: Place;
  drag?: {
    tiles: HTMLElement[];
    places: Place[];
    to: number;
    /** The request for the next frame, and when the last one was. */
    frame: number;
    time?: number;
  };
  /** Escape ended the drag, with the button still down. */
  over?: boolean;
}

/**
 * Lets the photos of a grid be dragged. `step` is what a button of the grid posts for a move, read
 * at the drop. Returns what takes it away again.
 */
export function dragPhotos(
  root: HTMLElement,
  step: (from: number, to: number) => { action: string; value: string }
): () => void {
  let hold: Hold | null = null;
  const tiles = () => [...root.querySelectorAll<HTMLElement>('[data-photo]')];
  const onPage = (at: Place): Place => ({ x: at.x + scrollX, y: at.y + scrollY });
  const shift = (tile: HTMLElement, from: Place, to: Place) => {
    tile.style.translate = `${to.x - from.x}px ${to.y - from.y}px`;
  };

  /** Every tile back where the document has it. */
  const settle = () => {
    delete root.dataset.sorting;
    for (const tile of tiles()) {
      tile.style.translate = '';
      delete tile.dataset.dragged;
    }
  };
  const end = () => {
    if (hold?.drag) cancelAnimationFrame(hold.drag.frame);
    hold = null;
  };

  /** The held tile under the pointer, the others where they would stand if it were let go now. */
  const show = ({ index, from, at, drag }: Hold) => {
    if (!drag) return;
    const { places } = drag;
    const own = places[index]!;
    const now = onPage(at);
    const tile = { x: own.x + now.x - from.x, y: own.y + now.y - from.y };
    drag.to = nearest(places, tile);
    for (const [i, element] of drag.tiles.entries())
      shift(element, places[i]!, i === index ? tile : places[placeAfter(i, index, drag.to)]!);
  };

  /** Scrolls while the pointer is near an edge and the grid goes on past it. */
  const scroll = (time: number) => {
    if (!hold?.drag || hold.over) return;
    const { drag, at } = hold;
    // The edges are where the bars of the screen end, as for everything else it scrolls to.
    const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(document.documentElement);
    const top = parseFloat(scrollPaddingTop) || 0;
    const bottom = innerHeight - (parseFloat(scrollPaddingBottom) || 0);
    const box = root.getBoundingClientRect();
    const up = Math.min(1, (top + EDGE - at.y) / EDGE);
    const down = Math.min(1, (at.y - bottom + EDGE) / EDGE);
    const by = up > 0 && box.top < top ? -up : down > 0 && box.bottom > bottom ? down : 0;
    // From frame to frame: the clock of an event can be another one.
    if (by && drag.time !== undefined) {
      scrollBy({ top: by * PER_MS * (time - drag.time), behavior: 'instant' });
      show(hold);
    }
    drag.time = time;
    drag.frame = requestAnimationFrame(scroll);
  };

  const press = (event: PointerEvent) => {
    if (hold?.drag || event.button !== 0 || !event.isPrimary) return;
    end();
    const target = event.target instanceof Element ? event.target : null;
    const tile = target?.closest<HTMLElement>('[data-photo]');
    const grip = target?.closest('[data-photo-grip]');
    const handle =
      grip ?? (event.pointerType === 'mouse' ? target?.closest('.ui-photo-edit') : null);
    if (!tile || !handle || root.dataset.sorting !== undefined || tiles().length < 2) return;
    // The dots are no control: a press on them would give the focus to the grid around them.
    if (grip) event.preventDefault();
    // The button is the photo and the word under it: only the photo is dragged.
    if (event.clientY > tile.firstElementChild!.getBoundingClientRect().bottom) return;
    const at = { x: event.clientX, y: event.clientY };
    hold = { pointer: event.pointerId, index: Number(tile.dataset.photo), from: onPage(at), at };
    handle.setPointerCapture(event.pointerId);
  };

  const travel = (event: PointerEvent) => {
    if (event.pointerId !== hold?.pointer || hold.over) return;
    // Let go where nothing told the page, such as in the menu of a control-click.
    if (!event.buttons) return cancel(event);
    hold.at = { x: event.clientX, y: event.clientY };
    if (!hold.drag) {
      if (apart(onPage(hold.at), hold.from) < SLACK) return;
      const all = tiles();
      const places = all.map((tile) => ({ x: tile.offsetLeft, y: tile.offsetTop }));
      hold.drag = { tiles: all, places, to: hold.index, frame: requestAnimationFrame(scroll) };
      root.dataset.sorting = '';
      all[hold.index]!.dataset.dragged = '';
    }
    show(hold);
  };

  /** A browser makes a click of a drag that ends on the button it began on. */
  const noClick = () => {
    const stop = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', stop, true));
  };

  const release = (event: PointerEvent) => {
    if (event.pointerId !== hold?.pointer) return;
    const { index, drag, over } = hold;
    end();
    if (!drag) return;
    noClick();
    if (over) return;
    if (drag.to === index) return settle();
    // In its new place already, for as long as the form is away.
    const tile = drag.tiles[index]!;
    delete tile.dataset.dragged;
    shift(tile, drag.places[index]!, drag.places[drag.to]!);
    submit(step(index, drag.to));
  };

  const submit = ({ action, value }: { action: string; value: string }) => {
    const form = root.closest('form');
    if (!form) return settle();
    const button = Object.assign(document.createElement('button'), {
      type: 'submit',
      name: 'arrange',
      value,
      formAction: action,
      formNoValidate: true,
      hidden: true,
    });
    // The writer of an article stops a submit while one of its cards is not finished.
    form.addEventListener(
      'submit',
      (event) => setTimeout(() => event.defaultPrevented && settle()),
      { once: true }
    );
    root.append(button);
    form.requestSubmit(button);
    button.remove();
  };

  const cancel = (event: PointerEvent) => {
    if (event.pointerId !== hold?.pointer) return;
    if (hold.drag) settle();
    end();
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !hold?.drag || hold.over) return;
    event.preventDefault();
    event.stopPropagation();
    cancelAnimationFrame(hold.drag.frame);
    hold.over = true;
    settle();
  };
  /** The dots lie on the photo: a tap on them that is no drag is a tap on the photo. */
  const tap = (event: MouseEvent) => {
    if (!(event.target instanceof Element) || !event.target.closest('[data-photo-grip]')) return;
    const edit = event.target.closest('[data-photo]')?.querySelector<HTMLElement>('.ui-photo-edit');
    edit?.focus({ preventScroll: true });
    edit?.click();
  };

  const listening = new AbortController();
  const { signal } = listening;
  root.addEventListener('pointerdown', press, { signal });
  root.addEventListener('pointermove', travel, { signal });
  root.addEventListener('pointerup', release, { signal });
  root.addEventListener('pointercancel', cancel, { signal });
  root.addEventListener('click', tap, { signal });
  // A card the article writer has selected is draggable as a whole, which would end this drag.
  addEventListener('dragstart', (event) => hold && event.preventDefault(), {
    capture: true,
    signal,
  });
  addEventListener('keydown', escape, { capture: true, signal });
  // Back to a page the browser kept: it shows the order its form has.
  addEventListener('pagehide', settle, { signal });
  return () => {
    end();
    listening.abort();
  };
}
