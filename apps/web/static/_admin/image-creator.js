// The admin's side of an image made in the image editor (MY-346). The editor is a window this page
// opened on another origin; the two talk with `postMessage`, by the contract of
// docs/reference/media.md § Images from the separate image editor. This page stores the image with
// the operator's own session, through the same route as every upload.
//
// A message counts only from the window opened here, on the configured origin, about this site's
// project. Anything else is ignored without an answer: it did not come from our editor, and an
// editor left open after its tab went to another site must not store there.
// The editor origin, project and site are server settings on the element, never the address.
import { offerCopy } from './copy.js';
import { send } from './upload-file.js';

const SCHEMA = 'dreamkit.image-export/draft-1';
/** A longer `message` makes the editor drop the whole answer. */
const MAX_MESSAGE = 300;
const MAX_KEY = 200;
const MAX_TITLE = 240;
const MAX_ALT = 500;

const root = document.querySelector('[data-image-creator]');
if (root) {
  const { imageCreator, project, site, media } = root.dataset;
  const status = root.querySelector('[data-status]');
  const login = root.querySelector('[data-login]');
  const results = root.querySelector('[data-results]');
  let editor = null;
  let rows = 0;
  /** Export key to the upload of it: a repeat gets the first one's answer, not a second item. */
  const uploads = new Map();

  const say = (text, signedOut = false) => {
    status.textContent = text;
    login.hidden = !signedOut;
  };

  const line = (value, max) =>
    typeof value === 'string' &&
    value.trim() !== '' &&
    value.length <= max &&
    !/[\r\n]/.test(value);
  const isExport = ({ exportKey, file, title, alt }) =>
    file instanceof File &&
    line(exportKey, MAX_KEY) &&
    line(title, MAX_TITLE) &&
    line(alt, MAX_ALT);

  /** The stored image: the way to it, and the alt text, which a file in Media has no field for. */
  function show(id, title, alt) {
    const row = root.querySelector('template').content.firstElementChild.cloneNode(true);
    rows += 1;
    for (const el of row.querySelectorAll('*'))
      for (const name of ['id', 'aria-labelledby', 'data-copy'])
        if (el.hasAttribute(name))
          el.setAttribute(
            name,
            el.getAttribute(name).replaceAll('image-creator-alt', `image-creator-alt-${rows}`)
          );
    const link = row.querySelector('a');
    link.href = `${media}/${id}`;
    link.textContent = link.textContent.replace('{title}', () => title);
    row.querySelector('code').textContent = alt;
    results.querySelector('ul').prepend(row);
    results.hidden = false;
    offerCopy(row.querySelector('button[data-copy]'));
  }

  async function upload({ file, title, alt }) {
    say(root.dataset.saving);
    const { choice, error, reason } = await send(`${media}/upload`, file);
    if (choice) {
      show(choice.id, title, alt);
      say(root.dataset.stored);
      return { kind: 'stored' };
    }
    const own = reason.replace(/-(\w)/g, (_, letter) => letter.toUpperCase());
    say(error || root.dataset[own], reason === 'signed-out');
    return { kind: 'refused', reason, ...(error && { message: error.slice(0, MAX_MESSAGE) }) };
  }

  function store(image) {
    const key = image.exportKey;
    let pending = uploads.get(key);
    if (!pending) {
      pending = upload(image).then((answer) => {
        // Not stored, or not known: the operator may try the same export again.
        if (answer.kind !== 'stored') uploads.delete(key);
        return answer;
      });
      uploads.set(key, pending);
    }
    return pending;
  }

  root.querySelector('[data-open]').addEventListener('click', () => {
    if (editor && !editor.closed) return editor.focus();
    // No `noopener`: the editor answers through its opener.
    editor = window.open(`${imageCreator}/projects/${encodeURIComponent(project)}`);
    say(editor ? '' : root.dataset.blocked);
  });

  window.addEventListener('message', async ({ source, origin, data }) => {
    if (!editor || source !== editor || origin !== imageCreator) return;
    if (data?.schema !== SCHEMA || data.project !== project) return;
    const answer = (message) =>
      source.postMessage({ schema: SCHEMA, project, ...message }, imageCreator);
    // Every `ready`, also on a window already connected: each export starts with a new one.
    if (data.kind === 'ready') answer({ kind: 'connected', site });
    else if (data.kind === 'export' && isExport(data))
      answer({ ...(await store(data)), exportKey: data.exportKey });
  });

  document.querySelector('[data-image-creator-fallback]').hidden = true;
  root.hidden = false;
}
