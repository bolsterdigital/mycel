// The length of an MP3 from its frames alone: the same however the file is cut into pieces, with
// tags around the sound, at another bit rate per frame, and none for what is no recording.
import { describe, expect, it } from 'vitest';
import { silentMp3 } from '../testing/mp3.js';
import { isMp3, MP3_START, mp3Duration, scanMp3 } from './mp3.js';

const join = (...parts: Uint8Array[]) => new Uint8Array(parts.flatMap((part) => [...part]));

/** The duration of `file` read in pieces of `size` bytes, the state stored as JSON in between. */
function measure(file: Uint8Array, size = file.length) {
  let scan = MP3_START;
  for (let at = 0; at < file.length; at += size)
    scan = JSON.parse(JSON.stringify(scanMp3(scan, file.subarray(at, at + size))));
  return mp3Duration(scan);
}

/** An ID3v2 tag with `size` bytes of cover that look like frames of another file. */
function tag(size: number) {
  const bytes = new Uint8Array(10 + size);
  bytes.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, size >> 7, size & 0x7f]);
  for (let at = 10; at + 4 < bytes.length; at += 50) bytes.set([0xff, 0xf3, 0x90, 0x00], at);
  return bytes;
}

describe('the length of an MP3', () => {
  // 100 frames of 1152 samples at 44.1 kHz.
  const SECONDS = 2612;

  it.each([4177, 417, 1000, 97, 11])('is the same in pieces of %i bytes', (size) => {
    expect(measure(silentMp3(100), size)).toBe(SECONDS);
  });

  it('leaves the tags at both ends out', () => {
    const end = new Uint8Array(128);
    end.set([0x54, 0x41, 0x47]);
    const file = join(tag(1000), silentMp3(100), end);
    for (const size of [file.length, 300, 13]) expect(measure(file, size)).toBe(SECONDS);
  });

  it('adds up frames of any bit rate and of MPEG 2', () => {
    // 320 kbit/s with padding is 1045 bytes.
    const loud = new Uint8Array(1045);
    loud.set([0xff, 0xfb, 0xe2, 0x00]);
    expect(measure(join(silentMp3(50), loud, loud, silentMp3(48)))).toBe(SECONDS);
    // MPEG 2 at 22.05 kHz and 64 kbit/s: 576 samples in 208 bytes.
    const low = new Uint8Array(208 * 100);
    for (let at = 0; at < low.length; at += 208) low.set([0xff, 0xf3, 0x80, 0x00], at);
    expect(measure(low)).toBe(SECONDS);
  });

  it('is none for another file, whatever its first bytes say', () => {
    const other = new Uint8Array(40_000).map((_, i) => (i * 7919 + (i >> 5)) % 251);
    expect(isMp3(other)).toBe(false);
    expect(measure(other)).toBeNull();
    expect(measure(join(tag(100), other))).toBeNull();
    expect(measure(join(silentMp3(2), other))).toBeNull();
    expect(measure(tag(1000))).toBeNull();
  });
});
