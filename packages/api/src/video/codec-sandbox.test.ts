// The filter is a program for the kernel; this runs it as the kernel would, for both architectures
// the image is built for. That it holds a real ffmpeg is proven in the image, on the architecture
// of the runner (scripts/audio-proof.mjs), so the other one's numbers are checked here.

import { describe, expect, it } from 'vitest';
import { codecFilter } from './codec-sandbox.js';

const [ALLOW, EPERM, KILL] = [0x7fff0000, 0x00050001, 0x80000000];

function answer(filter: Buffer, audit: number, call: number): number {
  let loaded = 0;
  for (let at = 0; ; at++) {
    const code = filter.readUInt16LE(at * 8);
    const k = filter.readUInt32LE(at * 8 + 4);
    const jump = (taken: boolean) => (at += filter.readUInt8(at * 8 + (taken ? 2 : 3)));
    if (code === 0x20) loaded = k === 4 ? audit : call;
    else if (code === 0x15) jump(loaded === k);
    else if (code === 0x35) jump(loaded >= k);
    else if (code === 0x06) return k;
    else throw new Error(`unknown instruction ${code}`);
  }
}

describe('the system calls of the codec', () => {
  // socket, socketpair, ptrace, process_vm_readv, io_uring_setup, pidfd_getfd, and every call that
  // sends a signal: kill, tkill, tgkill, rt_sigqueueinfo, rt_tgsigqueueinfo, pidfd_send_signal;
  // read, openat, execve and mmap, from asm/unistd_64.h and asm-generic/unistd.h.
  it.each([
    ['x64', 0xc000003e, [41, 53, 101, 310, 425, 438, 62, 200, 234, 129, 297, 424], [0, 257, 59, 9]],
    [
      'arm64',
      0xc00000b7,
      [198, 199, 117, 270, 425, 438, 129, 130, 131, 138, 240, 424],
      [63, 56, 221, 222],
    ],
  ])('%s: refuses the network and other processes, allows the rest', (arch, audit, no, yes) => {
    const filter = codecFilter(arch);
    for (const call of no) expect(answer(filter, audit, call), String(call)).toBe(EPERM);
    for (const call of yes) expect(answer(filter, audit, call), String(call)).toBe(ALLOW);
    expect(answer(filter, audit, 0x40000000 + 41)).toBe(EPERM);
    expect(answer(filter, 0x40000003, 0)).toBe(KILL);
  });

  it('has none to offer on another architecture', () => {
    expect(() => codecFilter('riscv64')).toThrow('no codec sandbox');
  });
});
