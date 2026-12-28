// `AudioExtractor` on ffmpeg: a recording in, one MP3 in `AUDIO_PROFILE` out. The recording is
// written to a directory of its own first, because an MP4 keeps its index at the end and has to be
// read twice; the codec sees that file and its output directory only (codec-sandbox.ts).
//
// ffprobe answers what the file is before ffmpeg decodes it, so "no sound" and "unreadable" are
// answers and not error texts to interpret. Its second run measures the MP3: the duration on record
// is that of the file, not of the video. Rejected: a pipe into ffmpeg (no index, see above) and
// copying an AAC track as it is (podcast clients and the ADR ask for MP3).

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, stat, statfs } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { AUDIO_PROFILE, type AudioExtractor, type ExtractedAudio } from '@mycel/core';
import { codecSandbox, type CodecLimits } from './codec-sandbox.js';

const GIB = 1024 ** 3;
/** The largest original decoded; the default `video.storage_max_bytes` of a site. */
const MAX_SOURCE_BYTES = 10 * GIB;
/** Half an hour of processor time decodes days of sound; 1 GiB of MP3 is eighteen hours. */
const LIMITS: CodecLimits = { seconds: 1800, memoryBytes: 2 * GIB, outputBytes: GIB };

const WORK_PREFIX = 'mycel-audio-';
/** Longer than any attempt runs: a work directory this old belongs to a worker that died. */
const ABANDONED_MS = 6 * 60 * 60 * 1000;

/** The containers a recording arrives in. A playlist is none of them: it names other files. */
const FORMATS = 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,asf,flv,mpeg,mpegts,mxf,ogg';
const READ = ['-v', 'error', '-protocol_whitelist', 'file', '-format_whitelist', FORMATS];

const Probe = z.object({
  streams: z.array(z.object({ codec_type: z.string().optional() })).default([]),
  format: z.object({ duration: z.coerce.number().positive() }).partial().default({}),
});

/** Remove what a worker that died left in the shared temporary directory. */
async function removeAbandoned(root: string): Promise<void> {
  for (const name of await readdir(root)) {
    if (!name.startsWith(WORK_PREFIX)) continue;
    const dir = join(root, name);
    // Another worker may remove the same directory at this moment.
    const age = await stat(dir).then(
      (s) => Date.now() - s.mtimeMs,
      () => 0
    );
    if (age > ABANDONED_MS) await rm(dir, { recursive: true, force: true });
  }
}

async function digest(path: string): Promise<Pick<ExtractedAudio, 'bytes' | 'sha256'>> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return { bytes: (await stat(path)).size, sha256: hash.digest('hex') };
}

export function ffmpegAudio({
  confined,
  root = tmpdir(),
  limits = LIMITS,
}: {
  /** The sandbox; only a development machine may go without. */
  confined: boolean;
  root?: string;
  limits?: CodecLimits;
}): AudioExtractor {
  return {
    async extract({ bytes, size, signal }, store) {
      if (size > MAX_SOURCE_BYTES) return { kind: 'refused', reason: 'failed' };
      await removeAbandoned(root);
      const disk = await statfs(root);
      if (disk.bavail * disk.bsize < size + limits.outputBytes)
        throw new Error('not enough temporary disk space to make the audio of this recording');

      const dir = await mkdtemp(join(root, WORK_PREFIX));
      const input = join(dir, 'recording');
      const output = join(dir, 'out');
      const mp3 = join(output, 'audio.mp3');
      try {
        await mkdir(output);
        let left = size;
        const bounded = new Transform({
          transform(chunk: Buffer, _encoding, done) {
            left -= chunk.length;
            done(
              left < 0 ? new Error('the recording is larger than its record says') : null,
              chunk
            );
          },
        });
        await pipeline(bytes, bounded, createWriteStream(input), { signal });

        const run = await codecSandbox(dir, limits, { confined });
        const files = { input, output };
        const probe = async (path: string, options: readonly string[]) => {
          const shown = ['-show_entries', 'stream=codec_type:format=duration', '-of', 'json'];
          const result = await run('ffprobe', [...options, ...shown, path], files, signal);
          return result.code === 0 ? Probe.safeParse(JSON.parse(result.stdout)).data : undefined;
        };

        const recording = await probe(input, READ);
        if (!recording?.streams.length) return { kind: 'refused', reason: 'failed' };
        if (!recording.streams.some((stream) => stream.codec_type === 'audio'))
          return { kind: 'refused', reason: 'no-audio' };

        const encoded = await run(
          'ffmpeg',
          [
            '-nostdin',
            ...READ,
            ...['-i', input, '-map', '0:a:0', '-map_metadata', '-1', '-map_chapters', '-1'],
            // Sound that starts after the picture, or drops out, keeps its place on the timeline.
            ...['-af', 'aresample=async=1:first_pts=0'],
            ...['-ac', String(AUDIO_PROFILE.channels), '-ar', String(AUDIO_PROFILE.sampleRate)],
            ...['-c:a', 'libmp3lame', '-b:a', String(AUDIO_PROFILE.bitsPerSecond)],
            ...['-threads', '1', '-f', 'mp3', mp3],
          ],
          files,
          signal
        );
        if (encoded.code !== 0) return { kind: 'refused', reason: 'failed' };
        const seconds = (await probe(mp3, ['-v', 'error']))?.format.duration;
        if (!seconds) return { kind: 'refused', reason: 'failed' };

        const audio = { ...(await digest(mp3)), durationMs: Math.round(seconds * 1000) };
        await store({ path: mp3 });
        return { kind: 'done', audio };
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}
