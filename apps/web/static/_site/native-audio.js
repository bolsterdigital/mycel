// A granted sound on a native `<audio>`, shared by the two places that play one: an episode's own
// MP3 (`episode-audio.js`) and the sound of a recording on top (`watch-or-listen.js`). The press
// has claimed the element with `play()`; here the grant is asked for and its address set. The
// address expires; when the browser is refused a range after that, the grant is asked once more
// and the listen goes on at the same second.
//
// An ES module in `static/`, under `script-src 'self'`. Rejected: a copy of the renewal in each
// place, as the video's once drifted apart.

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

/**
 * Plays on `audio` from `start` seconds. `soundOf` picks `{ src }` out of the JSON grant, `ready`
 * hears that the address is set, `unavailable` that the placement no longer grants.
 */
export function listen(
  audio,
  { endpoint, start = 0, soundOf = (grant) => grant, ready, unavailable }
) {
  let renewedAt = 0;
  let stopped = false;
  // Where to go on, while the element has no source to tell it itself.
  let position = start;
  let playing = true;

  async function source() {
    const grant = await grantOf(endpoint);
    if (stopped) return;
    const sound = grant && soundOf(grant);
    if (!sound) {
      stopped = true;
      return unavailable();
    }
    const first = !renewedAt;
    renewedAt = Date.now();
    audio.src = new URL(sound.src, endpoint).href;
    seek(position);
    if (playing) void audio.play().catch(() => {});
    if (first) ready?.();
  }

  /** Goes to a moment, also before the element knows its length (Safari then forgets it). */
  function seek(time) {
    position = time;
    if (!renewedAt) return;
    if (time > 0 || audio.currentTime > 0) audio.currentTime = time;
    if (audio.readyState < 1)
      audio.addEventListener(
        'loadedmetadata',
        () => {
          if (Math.abs(audio.currentTime - position) > 0.5) audio.currentTime = position;
        },
        { once: true }
      );
  }

  audio.addEventListener('error', () => {
    if (stopped || !renewedAt) return;
    // A grant that fails right after it was given is not an expiry: do not ask in a loop.
    if (Date.now() - renewedAt < 30_000) {
      stopped = true;
      return unavailable();
    }
    position = audio.currentTime;
    playing = !audio.paused && !audio.ended;
    void source();
  });
  void source();

  return {
    /** Stops for good; a grant under way sets nothing any more. */
    stop() {
      stopped = true;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    },
  };
}
