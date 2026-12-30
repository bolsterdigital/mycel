// A real MP3 for tests: silent MPEG 1 Layer III frames at 128 kbit/s and 44.1 kHz, 417 bytes and
// 1152 samples each. Every front that takes an episode's file measures the same bytes.
const FRAME = 417;

export function silentMp3(frames: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(frames * FRAME);
  for (let at = 0; at < bytes.length; at += FRAME) bytes.set([0xff, 0xfb, 0x90, 0x00], at);
  return bytes;
}
