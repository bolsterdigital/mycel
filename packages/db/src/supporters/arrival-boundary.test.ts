// Who may touch an arrival (ADR 044 rule 6): it is stored for numbers per campaign and for the
// person's own access export, so no list, segment, export of many people, automation or connector
// reads it. The types cannot say that, so this holds the list of files that name the port or the
// stored value. A new file here is a decision under that rule, not a line to add in passing.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const packages = fileURLToPath(new URL('../../../', import.meta.url));

/** Code only: a comment may name the rule. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

it('is read and written by these files only', () => {
  const found: string[] = [];
  for (const name of readdirSync(packages)) {
    let files: string[] = [];
    try {
      files = readdirSync(join(packages, name, 'src'), { recursive: true }) as string[];
    } catch {
      continue; // No source folder: not a package.
    }
    for (const file of files) {
      if (!/\.tsx?$/.test(file) || /\.(test|d)\.ts$|\.fixture\.ts$/.test(file)) continue;
      const path = join(name, 'src', file);
      if (/\barrivals?\b/.test(code(readFileSync(join(packages, path), 'utf8')))) found.push(path);
    }
  }
  expect(found.sort()).toEqual(
    [
      // The class, the setting and the port.
      'core/src/analytics/arrival-class.ts',
      'core/src/analytics/arrival.ts',
      'core/src/analytics/model.ts',
      'core/src/analytics/ports.ts',
      'core/src/analytics/service.ts',
      // The names of the classes only: visits counted elsewhere, of no act and no person.
      'core/src/analytics/visits.ts',
      // Numbers per campaign.
      'core/src/campaigns/arrivals.ts',
      'core/src/campaigns/tally.ts',
      // Stored with the act, and copied to the participation it becomes.
      'core/src/forms/model.ts',
      'core/src/forms/service.ts',
      'core/src/supporters/service.ts',
      // The person's own file.
      'core/src/supporters/record/export.ts',
      'core/src/supporters/record/model.ts',
      // Exports, the launch step and the adapters.
      'core/src/index.ts',
      'core/src/launch/steps.ts',
      'core/src/testing/memory/erasures/repository.ts',
      'core/src/testing/memory/store.ts',
      'core/src/testing/memory/supporters/arrivals.ts',
      'core/src/testing/memory/unit-of-work.ts',
      'core/src/use-cases.ts',
      'db/src/erasures.ts',
      'db/src/index.ts',
      'db/src/infra/schema.ts',
      'db/src/portability/storage/money.ts',
      'db/src/portability/storage/record-coverage.ts',
      'db/src/supporters/arrivals.ts',
    ].sort()
  );
});
