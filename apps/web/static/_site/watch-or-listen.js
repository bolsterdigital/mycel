// Watching or listening to the recording on top of a media article (ADR 040, amendment). The two
// buttons under the picture (`MediaStage.svelte`) submit the play form; without this module each
// opens its player page. With it a press switches in this place and goes on at the same second:
//   - listening puts the video's sources away, so no segment is asked for meanwhile, and plays the
//     recording's sound in an `<audio>` over the poster, which a phone keeps playing with its
//     screen off;
//   - watching takes that `<audio>` out and gives the same `<video>` its sources back, with the
//     captions the reader chose.
// The element that plays is handed over in the `managed-video` event `read-along.js` already
// follows, so the transcript, the chapters, `?t=` and sharing work the same in both.
//
// It decides during the submit event's capture on the stage, before the form's own listener
// (managed-video.js), and leaves the first press on "watch" to that one.
//
// An ES module in `static/`, under `script-src 'self'`. It sets no HTML and no style attribute.
// Rejected: the sound as the source of the `<video>` (one element less to swap, but a browser may
// stop a video element when the screen goes off) and hiding the picture while the stream goes on
// (it saves nothing).
import { begin, momentOfForm, players, unavailable, watch } from './managed-video.js';
import { listen } from './native-audio.js';

function enhance(stage) {
  const form = stage.querySelector('form[data-managed-video]');
  const buttons = [...stage.querySelectorAll('.media-mode')];
  let mode = null;
  let video = null;
  let audio = null;
  let sound = null;
  // Where the recording stood at the last switch, until the element that took over says so itself.
  let position = momentOfForm(form);

  function mark(next) {
    mode = next;
    for (const button of buttons)
      button.setAttribute('aria-pressed', String(button.value === next));
  }
  const moment = () => {
    const element = mode === 'listen' ? audio : video;
    return element?.currentTime || (element?.readyState ? 0 : position);
  };
  const handOver = (element) =>
    form.dispatchEvent(new CustomEvent('managed-video', { detail: element }));
  /** The browser's own choice of loudness goes along. */
  function sameVolume(to, from) {
    if (from) [to.volume, to.muted] = [from.volume, from.muted];
  }

  function toListen() {
    position = moment();
    mark('listen');
    // The video whose grant is still under way counts too: it is released when that arrives.
    video ??= stage.querySelector('.managed-video');
    players.get(video)?.release();
    if (video) video.hidden = true;
    const next = document.createElement('audio');
    audio = next;
    next.className = 'managed-audio';
    next.controls = true;
    next.preload = 'auto';
    next.setAttribute('aria-label', form.dataset.title);
    sameVolume(next, video);
    form.after(next);
    begin(form);
    // The press, claimed for this element before anything is awaited.
    void next.play()?.catch(() => {});
    sound = listen(next, {
      endpoint: form.action,
      start: position,
      soundOf: (grant) => grant.audio,
      ready: () => handOver(next),
      unavailable: () => unavailable(form, next),
    });
  }

  function toWatch() {
    position = moment();
    mark('watch');
    const from = audio;
    sound?.stop();
    audio?.remove();
    audio = sound = null;
    if (!video) {
      video = watch(form, position);
      return sameVolume(video, from);
    }
    video.hidden = false;
    sameVolume(video, from);
    // Without a player yet its grant is still under way and starts it (managed-video.js).
    const player = players.get(video);
    if (!player) return;
    player.resume(position);
    handOver(video);
  }

  stage.addEventListener(
    'submit',
    (event) => {
      if (event.target !== form) return;
      const asked = event.submitter?.value === 'listen' ? 'listen' : 'watch';
      if (asked === 'watch' && !video && mode === null) return;
      event.preventDefault();
      event.stopPropagation();
      if (asked === mode) void (mode === 'listen' ? audio : video)?.play()?.catch(() => {});
      else if (asked === 'listen') toListen();
      else toWatch();
    },
    true
  );
  // The video got its grant: the first press on "watch", or one the reader already left again.
  // In capture, so it runs before the read-along's own listener on the form.
  form.addEventListener(
    'managed-video',
    (event) => {
      if (event.detail.localName !== 'video') return;
      video = event.detail;
      if (mode === 'listen') {
        players.get(video)?.release();
        event.stopImmediatePropagation();
      } else if (mode === null) mark('watch');
    },
    true
  );
  form.addEventListener('managed-video-ended', () => {
    sound?.stop();
    for (const element of [video, audio]) element?.remove();
    video = audio = sound = null;
    mode = null;
    for (const button of buttons) button.removeAttribute('aria-pressed');
  });
}

for (const stage of document.querySelectorAll('[data-media-stage]:has(.media-mode)'))
  enhance(stage);
