// The upload loop against a server that keeps what it received, as the core does: every byte once
// and in order, also when answers get lost, the connection stays away or the editor stops.
import { describe, expect, it } from 'vitest';
import { uploadEpisode, type EpisodeFile, type Post } from './episode-audio-upload.js';

const PART = 10;
const bytes = Uint8Array.from({ length: 25 }, (_, i) => i);
const chosen = new File([bytes], 'aflevering.mp3');

/** `answers`: what happens to each request in turn, `ok` when the list is over. */
function server(answers: ('ok' | 'lost' | 'unanswered' | 'refused')[] = []) {
  const stored: number[] = [];
  let file: EpisodeFile | null = null;
  let requests = 0;
  const post: Post = async (data, sent) => {
    requests++;
    const fate = answers.shift() ?? 'ok';
    if (fate === 'lost') return null;
    if (fate === 'refused') return { error: 'Nee.' };
    if (!file) {
      const size = Number(data.get('bytes'));
      file = {
        id: 'a',
        filename: String(data.get('filename')),
        bytes: size,
        partBytes: PART,
        parts: Math.ceil(size / PART),
        received: 0,
        state: 'uploading',
        seconds: null,
      };
    } else if (Number(data.get('index')) === file.received) {
      const part = data.get('part') as File;
      sent(part.size + 200);
      stored.push(...new Uint8Array(await part.arrayBuffer()));
      const received = file.received + 1;
      const ready = received === file.parts;
      file = { ...file, received, ...(ready ? { state: 'ready', seconds: 3 } : {}) };
    }
    return fate === 'unanswered' ? null : { file };
  };
  return { post, stored, requests: () => requests };
}

const run = (post: Post, more: Partial<Parameters<typeof uploadEpisode>[2]> = {}) =>
  uploadEpisode(chosen, post, {
    progress: () => {},
    stopped: () => false,
    wait: async () => {},
    ...more,
  });

describe('the upload of an episode', () => {
  it('sends every byte once, in order, and says how far it is', async () => {
    const { post, stored, requests } = server();
    const seen: number[] = [];
    const done = await run(post, { progress: (share) => seen.push(share) });
    expect(done).toMatchObject({ outcome: 'ready', file: { received: 3, seconds: 3 } });
    expect(stored).toEqual([...bytes]);
    expect(requests()).toBe(4);
    expect(seen).toEqual([1, 1, 1]);
  });

  it('sends a part again when its answer was lost, without storing it twice', async () => {
    const { post, stored } = server(['ok', 'lost', 'unanswered', 'ok', 'unanswered', 'lost']);
    expect((await run(post)).outcome).toBe('ready');
    expect(stored).toEqual([...bytes]);
  });

  it('gives up after a few tries and goes on later where it was', async () => {
    const { post, stored } = server(['ok', 'ok', 'lost', 'lost', 'lost', 'lost']);
    const { file, outcome } = await run(post);
    expect([outcome, file?.received]).toEqual(['lost', 1]);
    expect((await run(post, { from: file })).outcome).toBe('ready');
    expect(stored).toEqual([...bytes]);
  });

  it('ends at a refusal and when the editor stops, with what there is to clean up', async () => {
    expect(await run(server(['refused']).post)).toEqual({ file: null, outcome: { error: 'Nee.' } });
    let stop = false;
    const { post, requests } = server();
    const stopping: Post = async (...args) => {
      const answer = await post(...args);
      stop = requests() === 2;
      return answer;
    };
    const { file, outcome } = await run(stopping, { stopped: () => stop });
    expect([outcome, file?.id, requests()]).toEqual(['stopped', 'a', 2]);
  });
});
