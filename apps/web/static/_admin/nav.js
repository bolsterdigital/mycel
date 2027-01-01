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

  // What opens over the page: the account in the bar, the screens of Manage or Settings beside the
  // menu, the services in its head and, on a phone, the menu itself. Escape closes it and gives the
  // focus back to its button, and so does going on beside it, without that. The same <details> can
  // stand in the page at another width, as Manage does in the menu of a phone. There it stays open.
  const over = () =>
    [...document.querySelectorAll('details[data-over-page][open]')].filter(({ lastElementChild }) =>
      ['absolute', 'fixed'].includes(getComputedStyle(lastElementChild).position)
    );
  // The services hang on the window, under a head that holds its place in the box that scrolls. On
  // iPadOS a fixed panel in a sticky head stays inside that box, which then cuts it off. So while it is
  // open this one is in the browser's top layer, in the same place, where nothing cuts it off.
  // Rejected: its `toggle` event, which comes a frame late in Chromium, and the head outside the box
  // that scrolls, which costs one more stop of Tab on every screen.
  new MutationObserver((changes) => {
    for (const { target } of changes) {
      if (!target.matches('.dreamkit-menu')) continue;
      const { open, lastElementChild: panel } = target;
      panel.popover = open ? 'manual' : null;
      if (open) panel.togglePopover?.(true);
    }
  }).observe(document, { subtree: true, attributeFilter: ['open'] });
  const closeFromInside = (panel) => {
    panel.open = false;
    panel.querySelector('summary').focus();
  };
  document.addEventListener('keydown', ({ key }) => {
    if (key !== 'Escape') return;
    for (const icon of icons()) if (labelled(icon)) icon.dataset.labelOff = '';
    over().forEach(closeFromInside);
  });
  for (const type of ['click', 'focusin'])
    document.addEventListener(type, ({ target }) => {
      for (const panel of over()) if (!panel.contains(target)) panel.open = false;
    });
  // A page that comes back with the browser's Back button comes back without what lay over it.
  addEventListener('pagehide', () => {
    for (const panel of over()) panel.open = false;
  });
  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('[data-nav-toggle]'))
      setView(root.dataset.adminNav === 'rail' ? 'full' : 'rail');
    // A service in a tab of its own leaves this page as it was, with the services still over it.
    if (event.target.closest('.dreamkit-menu__service[target]')) over().forEach(closeFromInside);
    // The menu of a phone opens on where you are: with the screens of Manage, when this is one.
    const menu = event.target.closest('.admin-menu > summary')?.parentElement;
    menu?.querySelector('details:has(> summary[aria-current])')?.setAttribute('open', '');
  });
})();
