// Vitest reporter: names every test that took more than half of its own time limit. A test close
// to its limit is green here and red on a busier runner, where it fails `main` with nothing
// wrong in the change: that happened three times in December 2026, each on the default five
// seconds. On GitHub each one is a warning on the run and on the file, so a test that
// grows is seen while it still passes. It never fails the run: the time a shared runner takes is
// no property of the change, and a hard gate would bring back the same random red at half the time.
// Hooks are not in it: Vitest gives a reporter no duration for them.
// Rejected: a higher default limit, which hides a test that hangs, and `slowTestThreshold`, one
// number for every test that says nothing about how close each is to its own limit.
import { relative } from 'node:path';

/** The share of its limit above which a test is named. */
export const SLOW_SHARE = 0.5;

/** `{ file, line, name, ms, limit }` of each test over the share, the closest to its limit first. */
export function closeToLimit(tests, share = SLOW_SHARE) {
  return tests
    .filter(({ ms, limit }) => limit > 0 && ms > limit * share)
    .sort((a, b) => b.ms / b.limit - a.ms / a.limit);
}

/** What GitHub needs escaped in a workflow command: the message, and stricter in a property. */
const data = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const property = (s) => data(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

/** The lines to print: workflow commands on GitHub, plain lines elsewhere, none without a test. */
export function report(slow, { github = false } = {}) {
  if (!slow.length) return [];
  return [
    `${slow.length} test(s) over half of their time limit: make them lighter, or give them a ` +
      'limit of their own with the reason (docs/architecture/testing.md rule 12).',
    ...slow.map(({ file, line, name, ms, limit }) => {
      const text = `${name}: ${Math.round(ms)} ms of ${limit} ms`;
      return github
        ? `::warning file=${property(file)},line=${line},title=Test close to its time limit::${data(text)}`
        : `  ${file}:${line} ${text}`;
    }),
  ];
}

export default class SlowTests {
  onInit(vitest) {
    this.vitest = vitest;
  }

  onTestRunEnd(modules) {
    const tests = [];
    for (const module of modules)
      for (const test of module.children.allTests()) {
        // Absent for a test that was skipped or never ran.
        const ms = test.diagnostic()?.duration;
        if (ms === undefined) continue;
        tests.push({
          file: relative(this.vitest.config.root, module.moduleId),
          line: test.location?.line ?? 1,
          name: test.fullName,
          ms,
          limit: test.options.timeout ?? test.project.config.testTimeout,
        });
      }
    const github = process.env.GITHUB_ACTIONS === 'true';
    for (const line of report(closeToLimit(tests), { github })) this.vitest.logger.log(line);
  }
}
