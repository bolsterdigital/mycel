// What an MP3 says about itself: whether bytes are one, and how long it plays. A file is a row of
// frames that each carry their own length and a fixed number of samples, so the duration is a sum
// over the headers. Nothing is decoded, and the sum holds for a constant and a variable bit rate
// alike. `scanMp3` takes the file in pieces and keeps what it needs between them in a small state
// that can be stored, so a recording of hours is measured while it is uploaded.
//
// Rejected: the length a header field claims (`TLEN`, Xing), which the uploader wrote and an edit
// leaves stale; a codec in the worker, which reads the whole file again to learn the same number;
// and an MPEG library in the core for thirty lines of table lookup (ADR 001).
import { base64ToBytes, bytesToBase64 } from '../util/bytes.js';

/** Layer III bit rates in kbit/s by header index: MPEG 1, then MPEG 2 and 2.5. */
const RATES_1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const RATES_2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
/** Sample rates of MPEG 1; MPEG 2 has half of each and 2.5 a quarter. */
const SAMPLE_RATES = [44_100, 48_000, 32_000];

interface Frame {
  /** The whole frame in bytes, its header included. */
  length: number;
  samples: number;
  sampleRate: number;
}

/** The Layer III frame whose header stands at `at`, or null. */
function frameAt(b: Uint8Array, at: number): Frame | null {
  if (b[at] !== 0xff) return null;
  const flags = b[at + 1] ?? 0;
  const rates = b[at + 2] ?? 0;
  const version = (flags >> 3) & 0x03;
  if ((flags & 0xe0) !== 0xe0 || version === 1 || (flags & 0x06) !== 0x02) return null;
  const first = version === 3;
  const kbits = (first ? RATES_1 : RATES_2)[rates >> 4];
  const base = SAMPLE_RATES[(rates >> 2) & 0x03];
  // Index 0 is a "free" bit rate, which says no length and which podcast apps do not play.
  if (!kbits || !base) return null;
  const sampleRate = first ? base : version === 2 ? base / 2 : base / 4;
  const samples = first ? 1152 : 576;
  const padding = (rates >> 1) & 1;
  return {
    length: Math.floor(((samples / 8) * kbits * 1000) / sampleRate) + padding,
    samples,
    sampleRate,
  };
}

const isTag = (b: Uint8Array) => b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33; // "ID3"

/**
 * An ID3 tag, or an MPEG Layer III frame header with a legal version, bit rate and sample rate.
 * A file is delivered with `nosniff` and as `audio/mpeg`, so this only keeps a wrong file out;
 * rejected: decoding the file, which would put an audio library in the core for no safer outcome.
 */
export function isMp3(b: Uint8Array): boolean {
  if (isTag(b)) return true;
  const [sync, flags, rates] = [b[0] ?? 0, b[1] ?? 0, b[2] ?? 0];
  return (
    sync === 0xff &&
    (flags & 0xe0) === 0xe0 &&
    (flags & 0x18) !== 0x08 &&
    (flags & 0x06) === 0x02 &&
    rates >> 4 !== 0x0f &&
    ((rates >> 2) & 0x03) !== 0x03
  );
}

/** Where a measurement stands between two pieces of a file; plain JSON. */
export interface Mp3Scan {
  /** Bytes of the next piece that belong to the tag or frame this one ended in. */
  skip: number;
  /** The few bytes at the end that were too short for a header, as base64. */
  tail: string;
  /** Bytes of the file read so far, of its opening tag, and of the frames found. */
  read: number;
  tag: number;
  audio: number;
  milliseconds: number;
  /** Of the first frame; a header with another rate is a coincidence in other data. */
  sampleRate: number | null;
}

export const MP3_START: Mp3Scan = {
  skip: 0,
  tail: '',
  read: 0,
  tag: 0,
  audio: 0,
  milliseconds: 0,
  sampleRate: null,
};

/** Read the next piece of the file; the first one holds at least the ten bytes of a tag's header. */
export function scanMp3(before: Mp3Scan, piece: Uint8Array): Mp3Scan {
  const kept = base64ToBytes(before.tail);
  let b = piece;
  if (kept.length) {
    b = new Uint8Array(kept.length + piece.length);
    b.set(kept);
    b.set(piece, kept.length);
  }
  const scan = { ...before, read: before.read + piece.length };
  let at = before.skip;
  if (before.read === 0 && isTag(b)) {
    // Four bytes of seven bits each, without the header itself and an optional footer.
    const size = [6, 7, 8, 9].reduce((n, i) => n * 128 + ((b[i] ?? 0) & 0x7f), 0);
    at = scan.tag = 10 + size + ((b[5] ?? 0) & 0x10 ? 10 : 0);
  }
  /** Whether what follows the frame is a frame too, as far as this piece shows. */
  const followed = (end: number) => end + 4 > b.length || frameAt(b, end) !== null;
  let inStep = scan.audio > 0;
  while (at + 4 <= b.length) {
    const frame = frameAt(b, at);
    const same = frame && (scan.sampleRate === null || frame.sampleRate === scan.sampleRate);
    if (same && (inStep || followed(at + frame.length))) {
      scan.sampleRate = frame.sampleRate;
      scan.audio += frame.length;
      scan.milliseconds += (frame.samples / frame.sampleRate) * 1000;
      at += frame.length;
      inStep = true;
    } else {
      at++;
      inStep = false;
    }
  }
  scan.skip = Math.max(0, at - b.length);
  scan.tail = at < b.length ? bytesToBase64(b.subarray(at)) : '';
  return scan;
}

/**
 * The duration once the whole file was read, or null when it is no recording: less than half of
 * what follows its opening tag is sound. A cover or lyrics after the last frame leave it one.
 */
export function mp3Duration(scan: Mp3Scan): number | null {
  const milliseconds = Math.round(scan.milliseconds);
  return milliseconds > 0 && scan.audio * 2 >= scan.read - scan.tag ? milliseconds : null;
}
