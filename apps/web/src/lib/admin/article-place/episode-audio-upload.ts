// Sends the MP3 of an episode to the admin route in the parts the core asks for, in order. A part
// whose answer got lost is sent again, which the core takes as the same one, so a dropped
// connection costs a pause and not the upload. The transport is a parameter: XMLHttpRequest in the
// browser, because `fetch` reports no progress of what it sends.
// Rejected: tus (a second protocol and client for one field) and parts side by side (the file is
// measured from front to back).

/** What the route answers: `EpisodeAudioView` of the core, or a refusal in the operator's words. */
export interface EpisodeFile {
  id: string;
  filename: string;
  bytes: number;
  partBytes: number;
  parts: number;
  received: number;
  state: 'uploading' | 'ready';
  seconds: number | null;
}
export type Answer = { file: EpisodeFile } | { error: string } | null;

/** Posts one form; `sent` hears the bytes on their way. Null: no answer, so it may be asked again. */
export type Post = (data: FormData, sent: (bytes: number) => void) => Promise<Answer>;

const PAUSES = [1000, 3000, 10_000];

export interface Upload {
  /** Where it stands; `resume` goes on from here after `lost`. */
  file: EpisodeFile | null;
  outcome: 'ready' | 'stopped' | 'lost' | { error: string };
}

export async function uploadEpisode(
  chosen: File,
  post: Post,
  options: {
    /** An upload of the same file that was lost, to go on with. */
    from?: EpisodeFile | null;
    /** The share of the file that has gone, 0 to 1. */
    progress: (share: number) => void;
    stopped: () => boolean;
    wait?: (ms: number) => Promise<void>;
  }
): Promise<Upload> {
  const { progress, stopped } = options;
  const wait = options.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const ask = async (fields: Record<string, string | Blob>, sent: (bytes: number) => void) => {
    for (let tries = 0; ; tries++) {
      const data = new FormData();
      for (const [name, value] of Object.entries(fields)) data.set(name, value);
      const answer = await post(data, sent);
      if (answer || stopped() || tries === PAUSES.length) return answer;
      await wait(PAUSES[tries]!);
      if (stopped()) return null;
    }
  };

  let file = options.from ?? null;
  while (file?.state !== 'ready') {
    const at: number = file ? file.received * file.partBytes : 0;
    const answer: Answer = file
      ? await ask(
          {
            id: file.id,
            index: String(file.received),
            part: chosen.slice(at, at + file.partBytes),
          },
          // A request is a little larger than its part.
          (bytes) => progress(Math.min(at + bytes, chosen.size) / chosen.size)
        )
      : await ask({ filename: chosen.name, bytes: String(chosen.size) }, () => {});
    if (answer && 'file' in answer) file = answer.file;
    if (stopped()) return { file, outcome: 'stopped' };
    if (!answer) return { file, outcome: 'lost' };
    if ('error' in answer) return { file, outcome: answer };
  }
  return { file, outcome: 'ready' };
}

/** The browser's transport. An expired session answers with the login page, which is no answer. */
export const postTo =
  (url: string, onRequest: (xhr: XMLHttpRequest) => void): Post =>
  (data, sent) =>
    new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      onRequest(xhr);
      xhr.open('POST', url);
      xhr.setRequestHeader('accept', 'application/json');
      xhr.upload.addEventListener('progress', (event) => sent(event.loaded));
      xhr.addEventListener('loadend', () => {
        let body = null;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          // A login page, a proxy's error or nothing at all.
        }
        if (xhr.status === 200 && body?.id) resolve({ file: body });
        else resolve(typeof body?.error === 'string' ? { error: body.error } : null);
      });
      xhr.send(data);
    });
