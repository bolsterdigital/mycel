// An episode's own MP3 plays in the page itself once the reader presses its button (ADR 046 rule 7).
// The server rendered a same-site POST form (`EpisodeAudio.svelte`); without JavaScript that form
// opens the player page. With it, the press puts the browser's own `<audio>` in the form's place
// and calls `play()` on it before anything is awaited, which is what lets Safari start it with
// sound. Only then is the grant asked for (`renew=1`, JSON), its address set and later renewed
// (`native-audio.js`).
//
// An ES module in `static/`, under `script-src 'self'`. It sets no HTML and no style attribute:
// text through `textContent`. Rejected: asking for a grant when the page loads (every page view of
// an episode would mint an address nobody plays).

import { listen } from './native-audio.js';

function unavailable(form, audio) {
  audio.remove();
  form.hidden = false;
  let note = form.parentElement.querySelector('.episode-player-unavailable');
  if (!note) {
    note = document.createElement('p');
    note.className = 'episode-player-unavailable';
    note.setAttribute('role', 'status');
    form.after(note);
  }
  note.textContent = form.dataset.unavailable;
}

for (const form of document.querySelectorAll('form[data-episode-audio]')) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (form.hidden) return;
    const audio = document.createElement('audio');
    audio.controls = true;
    audio.preload = 'auto';
    audio.setAttribute('aria-label', form.dataset.title);
    form.parentElement.querySelector('.episode-player-unavailable')?.remove();
    form.after(audio);
    form.hidden = true;
    audio.focus();
    // The press, claimed for this element: no source yet, so the promise settles later or not.
    void audio.play()?.catch(() => {});
    listen(audio, { endpoint: form.action, unavailable: () => unavailable(form, audio) });
  });
}
