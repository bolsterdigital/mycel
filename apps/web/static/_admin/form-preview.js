// Progressive enhancement for the preview beside a form's list of fields, which is a document of
// its own in a frame. Two things a page without this script does less well:
// - The frame is as tall as the form in it, so only the page scrolls. Without the script it has a
//   fixed height and scrolls inside.
// - While a field is open, another language changes the frame alone and what was typed stays where
//   it is. The field posts the language with its next save (`currentPreview`). Without the script
//   the same button posts the field, which asks first what to do with the input.
// Rejected: a message from the frame with its height (the preview runs no script) and a new `src`
// for the language (one more step in the history, so Back would not leave the page).
//
// The first height is set in the frame's own `load`, which the page waits for. Until the page has
// loaded, the browser holds it at the target of its address (`#form-settings` stands below the
// frame) and restores where a reload was. The observer comes one rendering too late for that: a form
// of nine fields then pushed that section out of the window. When the height changes later (in
// WebKit a letter is sometimes ready only then), the target stays where it stands on the screen.
// Rejected: going to the target again after each change, which pulls back an editor who scrolled.
const frame = document.querySelector('[data-form-preview]');

if (frame instanceof HTMLIFrameElement) {
  const size = (form) => {
    const border = frame.offsetHeight - frame.clientHeight;
    frame.style.blockSize = `${Math.ceil(form.getBoundingClientRect().height) + border}px`;
  };
  const observer = new ResizeObserver(([entry]) => {
    const target = document.querySelector(':target');
    const top = target?.getBoundingClientRect().top;
    size(entry.target);
    if (!target || top < 0 || top > innerHeight) return;
    const moved = target.getBoundingClientRect().top - top;
    if (moved) scrollBy(0, moved);
  });
  const fit = () => {
    const shown = frame.contentDocument;
    // Before the preview arrives the frame holds an empty page; its own `load` comes here again.
    if (shown?.readyState !== 'complete' || shown.URL === 'about:blank') return;
    size(shown.documentElement);
    observer.disconnect();
    observer.observe(shown.documentElement);
  };
  frame.addEventListener('load', fit);
  fit();

  const languages = document.querySelectorAll('button[name="leave"][value^="preview:"]');
  for (const button of languages)
    button.addEventListener('click', (event) => {
      event.preventDefault();
      const locale = button.value.slice('preview:'.length);
      const address = new URL(frame.src);
      address.searchParams.set('locale', locale);
      // The document that leaves measures 0 in WebKit and Firefox. A frame that follows it shortens
      // the page for one rendering, and the page loses its place.
      observer.disconnect();
      frame.contentWindow.location.replace(address);
      button.form.elements.namedItem('currentPreview').value = locale;
      for (const other of languages)
        other.setAttribute('aria-pressed', other === button ? 'true' : 'false');
    });
}
