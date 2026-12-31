// Keeps a photo grid where it was in the window while one of its steps goes to the server and comes
// back (`arrange`). What comes back is a new page, which a browser shows from the top and then
// scrolls until the control with the focus is in the middle: after a drop the head of the page
// flashed by, and the grid ended up to 300 px away from the pointer. On that page the grid loads
// this with `blocking="render"` (AdminScript.svelte), so the picture of the page before, with the
// photo where it was let go, stays until the grid stands in the same place.
// Rejected: no focus on the way back, which leaves the keyboard at the top of the page, and
// changing the form in place, which every script of the edit screen would have to follow.

const KEY = 'mycel.photos.top';
const GRID = '[data-photo-grid]';
const topOf = (grid) => grid.getBoundingClientRect().top;

document.addEventListener('submit', (event) => {
  const grid = event.submitter?.closest(GRID);
  if (!grid) return;
  try {
    sessionStorage.setItem(KEY, String(topOf(grid)));
  } catch {
    // No storage in this browser: the page comes back where the browser puts it.
  }
});

/** Where the grid stood when its step was sent, once. */
function recall() {
  try {
    const top = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return top === null ? null : Number(top);
  } catch {
    return null;
  }
}

// The server gives the focus to a control of the grid whose step it was.
const next = document.querySelector(`${GRID} [autofocus]`);
const was = next && recall();
if (was !== null) {
  // Here and not by the browser, which scrolls to what it gives the focus.
  next.focus({ preventScroll: true });
  scrollBy({ top: topOf(next.closest(GRID)) - was, behavior: 'instant' });
  // Added photos can have pushed it out of the window.
  next.scrollIntoView({ block: 'nearest', behavior: 'instant' });
}
