// Proof of the audio extraction in the image it ships in (ADR 040 rule 2): the real ffmpeg, the
// real sandbox, the image's own user, the container runtime's default profile. Run by the `image`
// job of verify.yml; by hand:
//
//   docker build -t mycel:ci . && docker run --rm -e PROOF_SECRET=x \
//     -v "$PWD/scripts/audio-proof.mjs:/audio-proof.mjs:ro" --entrypoint node mycel:ci /audio-proof.mjs
//
// The refusals are asked of ffprobe itself, because that is the program an uploaded file would
// take over. Each has a counterproof without the sandbox, so a refusal for another reason (a wrong
// path, no such server) does not pass for one. Rejected: a Vitest suite, which would need an
// ffmpeg and a util-linux on every machine that runs the tests and would still not test the image.

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, statSync, writeFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dist = '/app/packages/api/dist/video';
const { ffmpegAudio } = await import(`${dist}/audio.js`);
const { codecSandbox } = await import(`${dist}/codec-sandbox.js`);

const made = await mkdtemp(join(tmpdir(), 'proof-'));
const root = join(made, 'work');
await mkdir(root);
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
const picture = ['-f', 'lavfi', '-i', 'testsrc=d=20:s=320x180:r=10'];
const talking = join(made, 'talking.mp4');
const silent = join(made, 'silent.mp4');
const broken = join(made, 'broken.mp4');
const playlist = join(made, 'playlist.mp4');
const copy = join(made, 'audio.mp3');
// The sound starts two seconds after the picture, as in a recording with a late microphone.
const lateSound = ['-itsoffset', '2', '-f', 'lavfi', '-i', 'sine=f=440:d=18'];
ffmpeg(
  ...picture,
  ...lateSound,
  '-c:v',
  'libx264',
  '-c:a',
  'aac',
  '-metadata',
  'title=private',
  talking
);
ffmpeg(...picture, '-c:v', 'libx264', silent);
writeFileSync(broken, 'not a recording');
writeFileSync(playlist, `#EXTM3U\n#EXTINF:10,\nfile://${talking}\n#EXT-X-ENDLIST\n`);

const extract = (path, signal = new AbortController().signal) =>
  ffmpegAudio({ confined: true, root }).extract(
    { bytes: createReadStream(path), size: statSync(path).size, signal },
    (file) => copyFile(file.path, copy)
  );

const { kind, audio } = await extract(talking);
assert.equal(kind, 'done');
const mp3 = await readFile(copy);
assert.equal(audio.bytes, mp3.length);
assert.equal(audio.sha256, createHash('sha256').update(mp3).digest('hex'));
assert.ok(Math.abs(audio.durationMs - 20_000) < 150, `as long as the picture: ${audio.durationMs}`);
assert.ok(!mp3.includes('private'), 'the metadata of the recording stays behind');
const heard = execFileSync(
  'sh',
  ['-c', `ffmpeg -i "${copy}" -af silencedetect=n=-50dB:d=0.5 -f null - 2>&1`],
  { encoding: 'utf8' }
);
const starts = Number(/silence_end: ([\d.]+)/.exec(heard)?.[1]);
assert.ok(Math.abs(starts - 2) < 0.1, `the sound keeps its place: ${starts}`);
console.log(`audio: ${audio.bytes} bytes, ${audio.durationMs} ms, sound from ${starts} s`);

assert.deepEqual(await extract(silent), { kind: 'refused', reason: 'no-audio' });
assert.deepEqual(await extract(broken), { kind: 'refused', reason: 'failed' });
assert.deepEqual(await extract(playlist), { kind: 'refused', reason: 'failed' });
await assert.rejects(extract(talking, AbortSignal.abort(new Error('lease lost'))));
assert.deepEqual(await readdir(root), [], 'no attempt leaves its work directory');
console.log('refusals: no sound, unreadable, playlist, aborted; nothing left behind');

// What a recording that took over the decoder would try.
const output = join(made, 'out');
await mkdir(output);
const limits = { seconds: 20, memoryBytes: 2 * 1024 ** 3, outputBytes: 1024 ** 2 };
const runner = (confined) => codecSandbox(made, limits, { confined });
const [inside, outside] = [await runner(true), await runner(false)];
const files = { input: talking, output };
const signal = new AbortController().signal;
const server = createServer((_, res) => res.end('#')).listen(0, '127.0.0.1');
await new Promise((ready) => server.once('listening', ready));
const url = `http://127.0.0.1:${server.address().port}/`;
let requests = 0;
server.on('request', () => requests++);

const raw = (path) => ['-v', 'error', '-f', 'data', '-show_data', '-show_packets', path];
const environment = `/proc/${process.pid}/environ`;
const secret = Buffer.from('PROOF_SECRET').toString('hex').slice(0, 8);
const dumped = (text) => text.replace(/\s/g, '').includes(secret);

const open = await outside('ffprobe', raw(environment), files, signal);
assert.ok(dumped(open.stdout), 'counterproof: without the sandbox the secrets are readable');
for (const path of [environment, silent, '/app/package.json', '/etc/passwd']) {
  const refused = await inside('ffprobe', raw(path), files, signal);
  assert.notEqual(refused.code, 0, path);
  assert.match(refused.stderr, /Permission denied/, path);
}

await outside('ffprobe', ['-v', 'error', url], files, signal);
assert.ok(requests > 0, 'counterproof: without the sandbox the server is reached');
requests = 0;
const network = await inside('ffprobe', ['-v', 'error', url], files, signal);
assert.notEqual(network.code, 0);
assert.match(network.stderr, /Operation not permitted/);
assert.equal(requests, 0);

// ffprobe sends no signals, so perl stands in for a decoder that was taken over. The script is the
// input file: `perl -e` opens /dev/null, which the sandbox refuses.
const signals = join(made, 'signals.pl');
writeFileSync(
  signals,
  `my ($kind, $pid, $sig) = @ARGV;
my %calls = (x64 => [129, 297], arm64 => [138, 240]);
my ($queue, $thread) = @{$calls{'${process.arch}'}};
my $info = pack('iii', $sig, 0, -1) . ("\\0" x 116);
my $done = $kind eq 'process'
  ? syscall($queue, $pid + 0, $sig + 0, $info)
  : syscall($thread, $pid + 0, $pid + 0, $sig + 0, $info);
print $done == 0 ? 'sent' : "refused: $!";
`
);
const TERM = '15';
for (const kind of ['process', 'thread']) {
  const target = spawn('sleep', ['60']);
  const ended = new Promise((resolve) => target.once('exit', (_, by) => resolve(by)));
  const ask = (run) =>
    run('perl', [signals, kind, String(target.pid), TERM], { input: signals, output }, signal);
  const kept = await ask(inside);
  assert.equal(kept.stdout, 'refused: Operation not permitted', `${kind}: ${kept.stderr}`);
  assert.equal(target.exitCode ?? target.signalCode, null, `${kind}: the target still runs`);
  assert.equal((await ask(outside)).stdout, 'sent', `counterproof: ${kind}`);
  assert.equal(await ended, 'SIGTERM', `counterproof: ${kind}`);
}

const tone = ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc', '-t', '60', '-f', 'wav'];
const elsewhere = await inside('ffmpeg', [...tone, join(made, 'x.wav')], files, signal);
assert.match(elsewhere.stderr, /Permission denied/);
// 60 seconds of WAV is far over the limit of 1 MiB: the kernel stops the program.
await assert.rejects(async () => {
  const large = await inside('ffmpeg', [...tone, join(output, 'x.wav')], files, signal);
  assert.equal(large.code, 0, large.stderr);
}, 'a file over the limit is not written');
assert.ok(statSync(join(output, 'x.wav')).size <= limits.outputBytes);
server.close();
await rm(made, { recursive: true, force: true });
console.log('sandbox: no secrets, files, network, signals, or more output than allowed');
