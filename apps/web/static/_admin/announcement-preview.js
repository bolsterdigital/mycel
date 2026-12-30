// Progressive enhancement for the form of an announcement bar, whose preview stands above it in two
// frames, a wide one and one as wide as a phone. Without this script both show the bar as it was
// last saved. With it:
// - The words follow the typing: they go straight into the bar in both frames. What decides the
//   rest (the target, the period, a field that is emptied again) gives the frames a new address with
//   what the form holds, so the server draws the bar and no rule stands here a second time.
// - The sentences around the fields follow too. The preview carries them, hidden, under the names of
//   their places on this page, and they are moved as text.
// - A frame is as tall as the bar in it. Without the script it has a fixed height.
// Rejected: fetching a part of this page and putting its HTML in (a Trusted Types policy for one
// form), a JSON route (a second way to read the same answer) and a new `src` (a step in the history
// per change, so Back would not leave the page).
const DEBOUNCE_MS = 200;
const WORDS = { label: '.sa-label', text: '.sa-text', action: '.sa-action-words' };

const frames = [...document.querySelectorAll('[data-bar-preview]')];
const form = document.querySelector('[data-fact]')?.closest('form');

if (form && frames.length) {
  const field = (name) => form.elements.namedItem(name);

  /** The preview's address with what the form holds now; the rest of the address stays. */
  const address = () => {
    const url = new URL(frames[0].dataset.barPreview, location.href);
    for (const name of ['target', 'url', ...Object.keys(WORDS), 'startsAt', 'endsAt']) {
      url.searchParams.delete(name);
      if (field(name).value.trim()) url.searchParams.set(name, field(name).value);
    }
    return url;
  };

  let timer;
  const ask = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const url = address();
      for (const frame of frames) frame.contentWindow.location.replace(url);
    }, DEBOUNCE_MS);
  };

  /** Writes the typed words of one field into the bars; false when no bar is there to take them. */
  const write = (name) => {
    const words = field(name).value.trim();
    const parts = frames
      .map((frame) => frame.contentDocument?.querySelector(WORDS[name]))
      .filter(Boolean);
    if (words) for (const part of parts) part.textContent = words;
    return words !== '' && parts.length > 0;
  };

  form.addEventListener('input', ({ target }) => {
    if (target.name in WORDS && !write(target.name)) ask();
  });
  form.addEventListener('change', ({ target }) => {
    if (target.name && !(target.name in WORDS)) ask();
  });

  const place = (facts) => {
    for (const fact of facts)
      for (const spot of document.querySelectorAll(`[data-fact="${fact.dataset.fact}"]`)) {
        // Only what changed: the sentences on the period are read out when they do.
        if (spot.textContent !== fact.textContent) spot.textContent = fact.textContent;
        (spot.closest('[data-fact-box]') ?? spot).hidden = !fact.textContent;
      }
  };

  for (const frame of frames) {
    const observer = new ResizeObserver(([entry]) => {
      // The document that leaves measures 0 in WebKit and Firefox; the frame keeps its height.
      const height = Math.ceil(entry.target.getBoundingClientRect().height);
      if (height) frame.style.blockSize = `${height + frame.offsetHeight - frame.clientHeight}px`;
    });
    const shown = () => {
      const bar = frame.contentDocument?.querySelector('[data-bar]');
      // Before the preview arrives the frame holds an empty page; its own `load` comes here again.
      if (!bar) return;
      place(frame.contentDocument.querySelectorAll('[data-fact]'));
      // What was typed while this document was on its way.
      for (const name of Object.keys(WORDS)) write(name);
      observer.disconnect();
      observer.observe(bar);
    };
    frame.addEventListener('load', shown);
    shown();
  }
}
