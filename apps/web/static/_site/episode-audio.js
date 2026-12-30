// An episode's own MP3 plays in the page itself once the reader presses its button (ADR 046 rule 7).
// The server rendered a same-site POST form (`EpisodeAudio.svelte`); without JavaScript that form
// opens the player page. With it, the press puts the browser's own `<audio>` in the form's place
// and calls `play()` on it before anything is awaited, which is what lets Safari start it with
// sound. Only then is the grant asked for (`renew=1`, JSON) and its address set. The address
// expires; when the browser is refused a range after that, the grant is asked once more and the
// listen goes on at the same second.
//
// An ES module in `static/`, under `script-src 'self'`. It sets no HTML and no style attribute:
// text through `textContent`. Rejected: asking for a grant when the page loads (every page view of
// an episode would mint an address nobody plays).

async function grantOf(endpoint) {
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      body: new URLSearchParams({ renew: '1' }),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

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

function listen(form, audio) {
  const endpoint = form.action;
  let renewedAt = 0;
  let stopped = false;

  /** Asks for a grant and goes on from `position`; a refusal ends the listen. */
  async function source(position, resume) {
    const grant = await grantOf(endpoint);
    if (stopped) return;
    if (!grant) {
      stopped = true;
      return unavailable(form, audio);
    }
    renewedAt = Date.now();
    audio.src = new URL(grant.src, endpoint).href;
    if (position > 0) audio.currentTime = position;
    if (resume) void audio.play().catch(() => {});
  }

  audio.addEventListener('error', () => {
    // A grant that fails right after it was given is not an expiry: do not ask in a loop.
    if (stopped || !renewedAt || Date.now() - renewedAt < 30_000) {
      if (!stopped && renewedAt) {
        stopped = true;
        unavailable(form, audio);
      }
      return;
    }
    void source(audio.currentTime, !audio.ended);
  });
  void source(0, true);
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
    listen(form, audio);
  });
}
