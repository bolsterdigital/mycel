// Progressive enhancement for the shared MediaPicker (brief media-picker, TODO #66): search the
// site's images, upload by dropping or choosing files with progress per file, and show the
// chosen thumbnail at once. The server-rendered radio grid stays the whole path without this
// script. Everything is delegated from `document`, so pickers a hydrated page adds later (the
// article writer's image cards) work too; the tools are built the first time a dialog opens.
// Two pickers differ from that one. A gallery's library (PhotoPicker, `data-multiple`) has boxes:
// a ticked one stays ticked through every search, each uploaded file arrives ticked, and a hidden
// field keeps the order they were ticked in. A photo's own picker (`data-lazy`) comes with nothing
// but its choice and fetches the library when it opens, or a gallery of 24 held it 24 times.
// Uploads use XMLHttpRequest because fetch has no upload progress. Rejected: a client bundle for
// the admin, which ships none (ADR 009).
import { isImage, send } from './upload-file.js';

const DEBOUNCE_MS = 250;
const enhanced = new WeakSet();

const copyOf = (picker) => JSON.parse(picker.dataset.copy || '{}');
const isMultiple = (picker) => 'multiple' in picker.dataset;
/** The picker's own inputs for one file: it can be in the library and in the results at once. */
const inputsOf = (picker, id) =>
  [...picker.querySelectorAll('input')].filter(
    (i) => i.name === picker.dataset.name && i.value === id
  );
const isChosen = (picker, id) => inputsOf(picker, id).some((i) => i.checked);
/** Whether the gallery around this picker already shows the file: offered, not a second time. */
const isHeld = (picker, id) =>
  (picker.closest('[data-held]')?.dataset.held ?? '').split(' ').includes(id);
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');

function el(tag, attributes = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attributes)) {
    if (v === undefined || v === false) continue;
    if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children);
  return node;
}

/** One choice, the same markup as the component's `option` snippet. */
function option(picker, choice, checked = false) {
  const thumb = choice.thumb
    ? `${picker.dataset.choices.replace(/choices$/, '')}${choice.id}/thumb`
    : '';
  const held = !checked && isHeld(picker, choice.id);
  const input = el('input', {
    type: isMultiple(picker) ? 'checkbox' : 'radio',
    name: picker.dataset.name,
    value: choice.id,
    'data-label': choice.label,
    'data-thumb': thumb,
    // The gallery around it shows the new photo large, with its own caption and maker.
    'data-choice': 'lazy' in picker.dataset && JSON.stringify(choice),
    disabled: held,
  });
  input.checked = checked;
  const visual = thumb
    ? el('img', { src: thumb, alt: '', width: '160', height: '120', loading: 'lazy' })
    : el('span', { class: 'ui-media-option-blank' });
  return el('li', {}, [
    el('label', { class: 'ui-media-option' }, [
      input,
      visual,
      el('span', { class: 'ui-media-option-name', text: choice.label }),
      ...(held ? [el('span', { class: 'ui-hint', text: copyOf(picker).held })] : []),
    ]),
  ]);
}

/**
 * An uploaded image as this picker's choice, checked: after "No image", before the older images,
 * and announced with `change` as a click on it would be. Several stand in the order they came:
 * `previous` is the input of the one before. Also for a file dropped on the picker or on its image
 * block (`drop-replace.js`). Returns the input.
 */
export function addChoice(picker, choice, previous = null) {
  const initial = picker.querySelector('[data-picker-initial]');
  const li = option(picker, choice);
  const place = previous?.closest('li') ?? (isMultiple(picker) ? null : initial.firstElementChild);
  if (place) place.after(li);
  else initial.prepend(li);
  const input = li.querySelector('input');
  choose(input);
  return input;
}

/**
 * Files dropped on an empty gallery: its library opens and uploads them as if they were chosen
 * there. When every one arrived they go in at once, as a drop between two blocks does; otherwise
 * the dialog stays, with what went wrong and a tick at the rest.
 */
export function take(picker, files) {
  picker.querySelector('dialog')?.showModal();
  prepare(picker);
  const input = picker.querySelector('input[type="file"]');
  if (!input) return;
  const add = (event) =>
    event.detail.complete && picker.querySelector('[data-picker-done]').click();
  picker.addEventListener('mycel:uploaded', add, { once: true });
  input.files = files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Checks an input of a picker and says so, as a click would. */
export function choose(input) {
  input.checked = true;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function showChoice(picker, input) {
  const copy = copyOf(picker);
  const img = picker.querySelector('[data-picker-img]');
  const name = picker.querySelector('[data-picker-name]');
  const trigger = picker.querySelector('button[command="show-modal"]');
  if (img) {
    img.hidden = !input.dataset.thumb;
    if (input.dataset.thumb) img.src = input.dataset.thumb;
    else img.removeAttribute('src');
  }
  if (name) {
    name.textContent = input.value ? input.dataset.label || input.value : copy.none;
    name.classList.toggle('muted', !input.value);
  }
  if (trigger) trigger.textContent = input.value ? copy.change : copy.choose;
}

// Capturing, so it is done when the page counts the ticks: both inputs of one file agree, and the
// order field has the ids as they were ticked.
document.addEventListener(
  'change',
  (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.type !== 'checkbox') return;
    const picker = input.closest('[data-media-picker][data-multiple]');
    if (!picker || input.name !== picker.dataset.name) return;
    for (const twin of inputsOf(picker, input.value)) twin.checked = input.checked;
    const order = picker.querySelector('[data-picker-order]');
    const others = order.value.split(',').filter((id) => id && id !== input.value);
    order.value = (input.checked ? [...others, input.value] : others).join(',');
  },
  true
);

// Enter in the library answers the library: without this it saves the whole form.
document.addEventListener('keydown', (event) => {
  const input = event.target;
  if (event.key !== 'Enter' || event.isComposing || !(input instanceof HTMLInputElement)) return;
  const picker = input.closest('dialog')?.closest('[data-media-picker]');
  if (!picker || input.type === 'file' || !(input.type === 'search' || input.name)) return;
  event.preventDefault();
  if (input.type !== 'search') picker.querySelector('[data-picker-done]')?.click();
});

document.addEventListener('change', (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || input.type !== 'radio' || !input.checked) return;
  const picker = input.closest('[data-media-picker]');
  if (picker && input.name === picker.dataset.name) showChoice(picker, input);
});

/** The tools of a picker, built once: when its dialog opens for the first time. */
function prepare(picker) {
  if (enhanced.has(picker)) return;
  enhanced.add(picker);
  enhance(picker);
}

// `toggle` does not bubble; a capturing listener still sees it on every dialog.
document.addEventListener(
  'toggle',
  (event) => {
    const dialog = event.target;
    if (!(dialog instanceof HTMLDialogElement) || event.newState !== 'open') return;
    const picker = dialog.closest('[data-media-picker]');
    if (picker) prepare(picker);
  },
  true
);

function enhance(picker) {
  const copy = copyOf(picker);
  const tools = picker.querySelector('[data-picker-tools]');
  const initial = picker.querySelector('[data-picker-initial]');
  const results = picker.querySelector('[data-picker-results]');
  const id = picker.querySelector('dialog')?.id ?? 'picker';
  const lazy = 'lazy' in picker.dataset;
  if (!tools || !initial || !results) return;
  picker.querySelector('[data-picker-noscript]')?.remove();

  const search = el('input', { type: 'search', id: `${id}-search`, autocomplete: 'off' });
  const status = el('p', { class: 'ui-hint', role: 'status' });
  const more = el('button', { type: 'button', class: 'ui-button secondary', text: copy.more });
  const moreHost = el('div', { class: 'ui-media-picker-more', hidden: true }, [more]);
  tools.append(
    el('div', { class: 'ui-field' }, [el('label', { for: search.id, text: copy.search }), search])
  );

  let cursor = null;
  let query = '';
  let timer;
  let controller;

  /** Keep what is chosen when the results are replaced: it moves to the top of the grid. */
  function keepChosen() {
    for (const input of [...results.querySelectorAll('input:checked')]) {
      const inLibrary = inputsOf(picker, input.value).some((i) => initial.contains(i));
      if (!isMultiple(picker) || !inLibrary) initial.prepend(input.closest('li'));
    }
  }

  async function load(append) {
    controller?.abort();
    controller = new AbortController();
    const url = new URL(picker.dataset.choices, location.href);
    url.searchParams.set('q', query);
    if (picker.dataset.kind) url.searchParams.set('kind', picker.dataset.kind);
    if (append && cursor) url.searchParams.set('cursor', cursor);
    try {
      const response = await fetch(url, {
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(String(response.status));
      const body = await response.json();
      if (!append) {
        keepChosen();
        results.replaceChildren();
      }
      for (const choice of body.items) {
        // In view already, above the results: a lazy picker shows its choice and the library.
        if (lazy && inputsOf(picker, choice.id).some((i) => initial.contains(i))) continue;
        results.append(option(picker, choice, isChosen(picker, choice.id)));
      }
      cursor = body.nextCursor;
      moreHost.hidden = !cursor;
      status.textContent = results.children.length === 0 ? copy.nothing : '';
    } catch (error) {
      if (error.name === 'AbortError') return;
      status.textContent = lazy ? copy.loadFailed : copy.searchFailed;
      if (lazy) return;
      results.hidden = true;
      initial.hidden = false;
    }
  }

  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      query = search.value.trim();
      const searching = lazy || query !== '';
      results.hidden = !searching;
      initial.hidden = searching && !lazy;
      if (!searching) {
        keepChosen();
        results.replaceChildren();
        moreHost.hidden = true;
        status.textContent = '';
        return;
      }
      load(false);
    }, DEBOUNCE_MS);
  });
  more.addEventListener('click', () => load(true));
  results.after(moreHost);
  tools.append(status);
  if (lazy) {
    results.hidden = false;
    load(false);
  }

  if (picker.dataset.upload)
    tools.prepend(
      uploader(picker, copy, id, () => {
        // An upload lands in the full grid; leave a search so it can be seen.
        if (search.value) {
          search.value = '';
          query = '';
          if (lazy) return load(false);
          keepChosen();
          results.replaceChildren();
          results.hidden = true;
          moreHost.hidden = true;
          initial.hidden = false;
          status.textContent = '';
        }
      })
    );
}

function uploader(picker, copy, id, reveal) {
  const many = isMultiple(picker);
  const input = el('input', {
    type: 'file',
    id: `${id}-upload`,
    class: 'ui-filedrop',
    accept:
      picker.dataset.kind === 'document'
        ? 'application/pdf'
        : picker.dataset.kind === 'audio'
          ? 'audio/mpeg'
          : 'image/jpeg,image/png,image/webp,image/avif,image/gif',
    // A picker of one image takes one file: of several it kept the last and said nothing.
    multiple: many,
  });
  const progress = el('ul', { class: 'ui-media-uploads', 'aria-live': 'polite' });
  input.addEventListener('change', async () => {
    const files = [...(input.files ?? [])];
    input.value = '';
    if (files.length === 0) return;
    reveal();
    const tally = many && el('li');
    if (tally) progress.append(tally);
    let previous = null;
    let done = 0;
    for (const file of files) {
      const bar = el('progress', { max: '100', value: '0' });
      const line = el('span', { text: fill(copy.uploading, { filename: file.name }) });
      const item = el('li', {}, [line, bar]);
      progress.append(item);
      const { choice, error } = await send(picker.dataset.upload, file, (p) => (bar.value = p));
      bar.remove();
      if (!choice) {
        item.classList.add('ui-error');
        line.textContent = `${file.name}: ${error || copy.failed}`;
      } else if (!picker.dataset.kind && !isImage(choice)) {
        line.textContent = fill(copy.notImage, { filename: file.name });
      } else {
        previous = addChoice(picker, choice, previous);
        // Of several files each one that arrived is in the grid with its tick: one line counts
        // them, so what stays here is what went wrong.
        if (tally) {
          item.remove();
          tally.textContent = fill(copy.uploaded, { done: ++done, total: files.length });
        } else line.textContent = fill(copy.uploaded, { filename: choice.label });
      }
    }
    if (tally && !done) tally.remove();
    const complete = done === files.length;
    picker.dispatchEvent(new CustomEvent('mycel:uploaded', { detail: { complete } }));
  });
  return el('div', { class: 'ui-field' }, [
    el('label', { for: input.id, text: copy.drop }),
    input,
    progress,
  ]);
}
