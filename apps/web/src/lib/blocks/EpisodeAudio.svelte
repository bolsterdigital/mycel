<!-- An episode's own MP3 on its article (ADR 046 rule 7): the page holds a same-site POST and no
     address of the file. Without JavaScript the form opens a small player page; with it
     `/_site/episode-audio.js` asks for the grant on the press and plays it here in the browser's
     own player, which works by keyboard and on a phone's lock screen. Its words travel as data
     attributes, so the script carries no copy (ADR 007). The button stands right under the
     title it plays, so its name is what it shows: the verb and the length. Beside a video on top this is the
     listening version, with a position of its own (rule 4), and says so.
     Rejected: an `<audio>` with the granted address in the HTML (a cached page would carry a
     grant) and a player of our own making (the native one is the accessible one). -->
<script lang="ts">
  import { ui } from '../../i18n/index.js';
  import type { RenderEpisodeAudio, RenderModel } from './model.js';
  import { withBase } from './rich-text.js';

  let {
    audio,
    model,
    beside = false,
  }: { audio: RenderEpisodeAudio; model: RenderModel; beside?: boolean } = $props();
  const t = $derived(ui(model.locale));
</script>

<div class="episode-player width-normal">
  <form
    method="POST"
    action={withBase(model.base, audio.play)}
    data-episode-audio
    data-title={audio.title}
    data-unavailable={t('episode.unavailable')}
  >
    <button type="submit" class="button episode-player-button">
      <svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true" focusable="false">
        <path d="M4 2.5v11l9-5.5z" fill="currentColor" />
      </svg>
      <span>{t(beside ? 'episode.play.only' : 'episode.play')}</span>
      {#if audio.duration}<time datetime={audio.duration.iso}>{audio.duration.label}</time>{/if}
    </button>
  </form>
</div>
