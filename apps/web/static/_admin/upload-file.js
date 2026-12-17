// One file to the media upload route (`media/upload`), for every script that uploads: the media
// picker, the library's window-wide drop and the edit screen's drop and paste. XHR, because
// fetch has no upload progress. Resolves with `{ choice }` (the route's 201 JSON) or with
// `{ error, reason }`: the refusal in the operator's words, or '' when there was no answer to
// read, and which kind of no it was for a script that acts on it (image-creator.js). Never rejects.
// A photo over the stored edge is scaled down first (`shrink-image.js`); one the browser
// cannot scale is refused here as `too-large`, without a request.
// Rejected: a copy per script, which had already drifted (one had a timeout, one did not).

import { shrink } from './shrink-image.js';

/**
 * `unknown` whenever the file may have been stored after all. An expired session is a redirect
 * the browser follows, so it shows as the login page's address and not as a status.
 */
function reasonOf(xhr, error) {
  if (xhr.responseURL && new URL(xhr.responseURL).pathname === '/admin/login') return 'signed-out';
  if (xhr.status === 403) return 'forbidden';
  if (xhr.status === 413) return 'too-large';
  return xhr.status >= 400 && xhr.status < 500 && error ? 'rejected' : 'unknown';
}

export async function send(url, chosen, onProgress = () => {}) {
  const ready = await shrink(chosen).catch(() => ({ file: chosen }));
  if (!ready.file) return { error: ready.refused, reason: 'too-large' };
  const file = ready.file;
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.timeout = 120000;
    xhr.setRequestHeader('accept', 'application/json');
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    });
    xhr.addEventListener('load', () => {
      let body = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // A login page after an expired session, or a proxy error: no JSON.
      }
      if (xhr.status === 201 && body?.id) return resolve({ choice: body });
      const error = body?.error ?? '';
      resolve({ error, reason: reasonOf(xhr, error) });
    });
    for (const event of ['error', 'timeout', 'abort'])
      xhr.addEventListener(event, () => resolve({ error: '', reason: 'unknown' }));
    const data = new FormData();
    data.append('file', file);
    xhr.send(data);
  });
}

/** An upload the edit screen can place as an image: not a document and not a sound file. */
export const isImage = (choice) => !!choice && !choice.document && !choice.audio;

/**
 * One file's line in an upload list: its words and a progress bar the caller fills, so every
 * drop shows its progress the same way. The bar is named by the words it starts with.
 */
export function progressRow(text) {
  const row = document.createElement('li');
  const label = document.createElement('span');
  label.textContent = text;
  const bar = document.createElement('progress');
  bar.max = 100;
  bar.value = 0;
  bar.setAttribute('aria-label', text);
  row.append(label, bar);
  return { row, label, bar };
}
