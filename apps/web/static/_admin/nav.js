// The admin's menu and the bar over it. The collapse button (#87): from 60rem the sidebar can shrink
// to a rail of icons, and the browser remembers it. A classic script in <head>, so the stored choice
// is on <html> before the first paint and the menu never jumps from full to rail. bar.css shows the
// button only once `data-admin-nav` is there, so without this script there is no dead control and
// the menu stays as it is; the button's two labels are both in the markup and CSS shows the one that
// fits, so nothing here writes copy. Rejected: a cookie read by the server (a request header and a
// server branch for a per-browser view preference), and a rail that switches on by itself per
// screen. Editors start with the rail to leave room for writing; an explicit choice wins.
// After that the words of the icons, and closing what lies open over the page. All of it adds to
// native links, buttons and disclosures that work without it.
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
  // From the sidebar and the bar, each near the top of the page: an edit screen has tens of thousands
  // of elements, and this runs as it scrolls.
  const within = (host, controls) => document.querySelector(host)?.querySelectorAll(controls) ?? [];
  const sidebarRows = () => within('.admin-sidebar', 'a, summary, button');
  const icons = () => [...sidebarRows(), ...within('.admin-bar', '.admin-bar-icon')];
  const labelled = (row) => row.matches(':is(:hover, :focus-visible)');
  const placeLabels = () => {
    for (const row of sidebarRows())
      if (labelled(row)) {
        const { top, height } = row.getBoundingClientRect();
        row.style.setProperty('--rail-label-at', `${top + height / 2}px`);
      }
    // Left by the pointer and the focus, an icon that Escape silenced speaks again.
    for (const icon of icons()) if (!labelled(icon)) delete icon.dataset.labelOff;
  };
  for (const type of ['mouseover', 'focusin', 'scroll'])
    document.addEventListener(type, placeLabels, { capture: true, passive: true });

  // What opens over the page: the account in the bar, the menu on a phone. Escape closes it and
  // gives the focus back to its button, and so does going on beside it, without that. On a wide
  // screen the menu's button is not there, and neither is anything to close.
  const over = () =>
    [...document.querySelectorAll('details[data-over-page][open]')].filter(
      (panel) => panel.querySelector('summary').getClientRects().length
    );
  document.addEventListener('keydown', ({ key }) => {
    if (key !== 'Escape') return;
    for (const icon of icons()) if (labelled(icon)) icon.dataset.labelOff = '';
    for (const panel of over()) {
      panel.open = false;
      panel.querySelector('summary').focus();
    }
  });
  for (const type of ['click', 'focusin'])
    document.addEventListener(type, ({ target }) => {
      for (const panel of over()) if (!panel.contains(target)) panel.open = false;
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
