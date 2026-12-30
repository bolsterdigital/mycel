// Progressive enhancement for the dashboard's "Visits" widget (lib/admin/dashboard/
// VisitBrief.svelte): once the dashboard stands, fetch the visits screen and copy the one sentence
// it carries in `data-visits-brief` (today and yesterday, or why the counter has no answer) into
// the widget. The dashboard itself never waits for the counter. Without this script the widget
// has its link to that screen. A fetch that fails, a sign-in page or a page without the sentence
// writes nothing: a missing number must not read as a number.
// Rejected: a JSON endpoint (a second read path, and the words would be built here beside the
// catalogue's) and inserting the screen's markup (a sentence needs no markup).
const target = document.querySelector('[data-visits-from]');
if (target instanceof HTMLElement && !target.dataset.visitsAsked) {
  target.dataset.visitsAsked = 'yes';
  // This origin's own page, parsed into a document that runs nothing (Trusted Types, vite.config.ts).
  const policy = window.trustedTypes?.createPolicy('mycel-visits-html', { createHTML: (s) => s });
  const inert = (html) => policy?.createHTML(html) ?? html;
  const ask = async () => {
    try {
      const res = await fetch(target.dataset.visitsFrom, {
        credentials: 'same-origin',
        headers: { accept: 'text/html' },
      });
      if (res.redirected || !res.ok) return;
      const brief = new DOMParser()
        .parseFromString(inert(await res.text()), 'text/html')
        .querySelector('[data-visits-brief]')
        ?.getAttribute('data-visits-brief');
      if (!brief) return;
      target.textContent = brief;
      target.hidden = false;
    } catch {
      // Offline or refused: the link under it still leads to the screen.
    }
  };
  void ask();
}
