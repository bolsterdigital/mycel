// Runs the distribution's ffmpeg and ffprobe, and our face detector, on a file somebody uploaded,
// with nothing in reach.
// The worker holds the schema owner's credentials, and a process of the same user can read them in
// `/proc/<pid>/environ` whatever environment it was given itself; so an empty environment is not
// enough. Three programs of util-linux and the kernel close it, without privileges and under the
// default profile of the container runtime:
//
//   * Landlock (`setpriv --landlock-*`): the process opens its input, its output directory and the
//     programs under /usr, and nothing else. /proc, /app and the rest of /tmp are refused, and a
//     process outside its own domain cannot be traced.
//   * a seccomp filter (`codecFilter`): no sockets, no memory of other processes, and none of the six
//     calls that send a signal. The kernel can still be made to deliver one (a pipe's owner).
//   * `prlimit`: processor time, address space, file size and open files; the wall clock is ours.
//
// When the kernel or `setpriv` lacks one of them the program does not start and the job fails
// visibly: production never decodes outside the sandbox. Development on a machine without it
// (macOS, util-linux before 2.40) runs with the empty environment only, see `codecSandbox`.
// Rejected: bubblewrap (user namespaces are refused in an ordinary container), a container of its
// own per installation (a second service and a protocol for one command), and ffmpeg in WebAssembly
// (not the build the distribution keeps patched, and 4 GB is its ceiling).

import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** System calls refused, by architecture: the two the image is built for. */
const SYSCALLS = {
  x64: {
    audit: 0xc000003e,
    // socket, socketpair, kill, ptrace, tkill, tgkill, process_vm_readv, process_vm_writev,
    // rt_sigqueueinfo, rt_tgsigqueueinfo
    refused: [41, 53, 62, 101, 200, 234, 310, 311, 129, 297],
  },
  arm64: {
    audit: 0xc00000b7,
    refused: [198, 199, 129, 117, 130, 131, 270, 271, 138, 240],
  },
} as const;
/** The same number on both: pidfd_send_signal, io_uring_setup, pidfd_open, pidfd_getfd. */
const REFUSED_EVERYWHERE = [424, 425, 434, 438];

/**
 * The classic BPF program `setpriv --seccomp-filter` loads: another architecture kills the
 * process, a refused call answers EPERM, everything else runs under the container's own profile.
 * On x64 numbers from 0x40000000 are the x32 calls, a second door to the same ones.
 */
export function codecFilter(arch: string): Buffer {
  const target = Object.hasOwn(SYSCALLS, arch) ? SYSCALLS[arch as keyof typeof SYSCALLS] : null;
  if (!target) throw new Error(`no codec sandbox for ${arch}`);
  const refused = [...target.refused, ...REFUSED_EVERYWHERE];
  const op = (code: number, whenTrue: number, whenFalse: number, k: number) => {
    const instruction = Buffer.alloc(8);
    instruction.writeUInt16LE(code, 0);
    instruction.writeUInt8(whenTrue, 2);
    instruction.writeUInt8(whenFalse, 3);
    instruction.writeUInt32LE(k, 4);
    return instruction;
  };
  const [LOAD, EQUAL, AT_LEAST, RETURN] = [0x20, 0x15, 0x35, 0x06];
  return Buffer.concat([
    op(LOAD, 0, 0, 4),
    op(EQUAL, 1, 0, target.audit),
    op(RETURN, 0, 0, 0x80000000),
    op(LOAD, 0, 0, 0),
    op(AT_LEAST, refused.length + 1, 0, 0x40000000),
    ...refused.map((call, i) => op(EQUAL, refused.length - i, 0, call)),
    op(RETURN, 0, 0, 0x7fff0000),
    op(RETURN, 0, 0, 0x00050001),
  ]);
}

export interface CodecLimits {
  /** Processor seconds, and the same again on the wall clock before the process is killed. */
  seconds: number;
  memoryBytes: number;
  outputBytes: number;
}

export interface CodecRun {
  code: number;
  stdout: string;
  stderr: string;
}

/** What `prlimit` and `setpriv` themselves answer when they cannot do their part. */
const NOT_STARTED = [126, 127];
const MAX_TEXT = 64 * 1024;

/** A signal ended the program: a limit of the sandbox, or its wall clock. */
export class CodecStopped extends Error {}

export type RunCodec = (
  program: 'ffmpeg' | 'ffprobe' | 'mycel-detect-faces',
  args: readonly string[],
  /** `input` is read, `output` is a directory it may write a new file in. */
  files: { input: string; output: string },
  signal?: AbortSignal
) => Promise<CodecRun>;

/**
 * A runner whose filter lives in `dir`, outside what the codec can reach. It resolves with the
 * program's own exit code; a machine that cannot start it, a signal and the time limit throw.
 */
export async function codecSandbox(
  dir: string,
  limits: CodecLimits,
  { confined }: { confined: boolean }
): Promise<RunCodec> {
  const filter = join(dir, 'filter');
  if (confined) await writeFile(filter, codecFilter(process.arch));
  return (program, args, { input, output }, signal) => {
    const rule = (access: string, path: string) => [
      '--landlock-rule',
      `path-beneath:${access}:${path}`,
    ];
    const command = confined
      ? [
          '/usr/bin/prlimit',
          '--core=0',
          '--nofile=64',
          `--cpu=${Math.ceil(limits.seconds)}`,
          `--as=${limits.memoryBytes}`,
          `--fsize=${limits.outputBytes}`,
          '/usr/bin/setpriv',
          '--no-new-privs',
          '--landlock-access',
          'fs',
          ...rule('execute,read-file,read-dir', '/usr'),
          ...rule('read-file', '/etc/ld.so.cache'),
          ...rule('read-file', input),
          ...rule('read-file,write-file,make-reg,truncate', output),
          '--seccomp-filter',
          filter,
          `/usr/bin/${program}`,
          ...args,
        ]
      : [program, ...args];
    return new Promise<CodecRun>((resolve, reject) => {
      const child = spawn(command[0]!, command.slice(1), {
        cwd: output,
        env: confined ? {} : { PATH: process.env['PATH'] },
        stdio: ['ignore', 'pipe', 'pipe'],
        ...(signal ? { signal } : {}),
        killSignal: 'SIGKILL',
        timeout: limits.seconds * 1000,
      });
      const read = (stream: NodeJS.ReadableStream) => {
        let text = '';
        stream.on('data', (chunk: Buffer) => {
          if (text.length < MAX_TEXT) text += chunk.toString('utf8');
        });
        return () => text.slice(0, MAX_TEXT);
      };
      const [stdout, stderr] = [read(child.stdout), read(child.stderr)];
      child.on('error', reject);
      child.on('close', (code, killed) => {
        if (code === null) reject(new CodecStopped(`${program} was stopped by ${killed}`));
        else if (confined && NOT_STARTED.includes(code))
          reject(new Error(`the codec sandbox did not start: ${stderr().trim()}`));
        else resolve({ code, stdout: stdout(), stderr: stderr() });
      });
    });
  };
}
