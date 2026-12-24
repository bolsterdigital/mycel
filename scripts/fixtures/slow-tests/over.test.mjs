// Tests on purpose over and under half of their limit, for `scripts/slow-tests.test.mjs`. Outside
// every `include` of the real run. Each has seconds to spare before its limit, so a busy runner
// does not turn the proof itself red.
import { describe, it } from 'vitest';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe.concurrent('limits', () => {
  it('is over the default limit', () => wait(2100));
  it('is over its own limit', () => wait(3100), 6000);
  it('takes as long, with a limit that gives it room', () => wait(2100), 60_000);
  it('is quick', () => {});
  it.skip('does not run', () => {});
});
