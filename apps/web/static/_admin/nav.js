// The admin menu's collapse button (#87): from 60rem the sidebar can shrink to a rail of icons,
// and the browser remembers it. A classic script in <head>, so the stored choice is on <html>
// before the first paint and the menu never jumps from full to rail. admin.css shows the button
// only once `data-admin-nav` is there, so without this script there is no dead control and the
// menu stays as it is; the button's two labels are both in the markup and CSS shows the one that
// fits, so nothing here writes copy. Rejected: a cookie read by the server (a request header and a
// server branch for a per-browser view preference), and a rail that switches on by itself per
// screen. Editors start with the rail to leave room for writing; an explicit choice wins.
(() => {
  const KEY = 'mycel.admin.nav';
  const root = document.documentElement;
  // Already running in this document (AdminScript imports what a later mount needs).
  if (root.dataset.adminNav) return;
  let stored = null;
  try {
    stored = localStorage.getItem(KEY);
  } catch {
    // Storage blocked (private mode, a policy): the button still works for this page.
  }
  const editor =
    /^\/admin\/[^/]+\/content\/[^/]+\/?$/.test(location.pathname) &&
    !/\/(new|trash|examples)\/?$/.test(location.pathname);
  root.dataset.adminNav = stored === 'rail' || (stored !== 'full' && editor) ? 'rail' : 'full';
  const setView = (next) => {
    root.dataset.adminNav = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // As above: the choice holds until the next page.
    }
  };
  // The label beside an icon of the rail is fixed, or the scrolling sidebar would cut it off, and
  // admin.css puts it at this height. It needs one: the sidebar is sticky, and to a fixed box without
  // a place of its own WebKit and Firefox add what the page has scrolled. The height is on the row,
  // not on the sidebar, because the pointer and the focus can each show a label. Rejected: anchor
  // positioning in CSS alone, which leaves a browser without it with the label of another icon.
  // The sidebar first: an edit screen has tens of thousands of elements, and this runs as it scrolls.
  const sidebarRows = () =>
    document.querySelector('.admin-sidebar')?.querySelectorAll('a, summary, button') ?? [];
  const labelled = (row) => row.matches(':is(:hover, :focus-visible)');
  const placeLabels = () => {
    for (const row of sidebarRows()) {
      // Left by the pointer and the focus, a row that Escape silenced speaks again.
      if (!labelled(row)) delete row.dataset.labelOff;
      else {
        const { top, height } = row.getBoundingClientRect();
        row.style.setProperty('--rail-label-at', `${top + height / 2}px`);
      }
    }
  };
  for (const type of ['mouseover', 'focusin', 'scroll'])
    document.addEventListener(type, placeLabels, { capture: true, passive: true });
  document.addEventListener('keydown', ({ key }) => {
    if (key !== 'Escape') return;
    for (const row of sidebarRows()) if (labelled(row)) row.dataset.labelOff = '';
  });
  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('[data-nav-toggle]')) {
      setView(root.dataset.adminNav === 'rail' ? 'full' : 'rail');
      return;
    }
    const summary = event.target.closest('.admin-sidebar summary[data-nav-expand]');
    if (summary && root.dataset.adminNav === 'rail' && matchMedia('(min-width: 60rem)').matches) {
      // A rail has no room for a child panel. Expand it, then let the native disclosure open;
      // an already-open group must stay open rather than closing on this first rail click.
      setView('full');
      summary.parentElement.open = false;
    }
  });
})();
