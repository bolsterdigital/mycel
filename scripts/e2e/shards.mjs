// Which spec runs in which CI shard, and how many runs a project may hold. CI starts six
// shards per project; `npm run test:e2e -- --plan=<n>` runs the specs of shard n.
//
// Playwright's own `--shard` cuts the file list in even numbers of tests, and a test here takes
// anything from 0.1 to 30 seconds: one shard ran 9:52 of its 12 minutes while another held two
// tests. This plan follows measured time instead. A shard has two workers and a spec is one serial
// unit, so a shard takes as long as its heaviest spec or half of its sum, whichever is more. A loop
// over pages that share nothing runs in parallel mode and spreads over both workers: that is why
// `ui-gate` fills a shard alone. Measured in a11y; the no-js project takes less everywhere.
// Rejected: `--shard` with weights per shard (an undocumented variable, and it still cuts in file
// order), and a plan computed from the last run (a second store of timings to keep, and a shard
// that differs per run is one nobody can repeat).

/**
 * The specs of each shard, heaviest first. Every spec is in exactly one (e2e-budget.test.mjs).
 * `media` and `admin` stay apart: two tests of the first keep live media rows without files in site
 * probe while they run, and the export the second asks of that site refuses such a row.
 */
export const SHARDS = [
  ['ui-gate'],
  ['public-site', 'quality-corpus'],
  ['content-blocks', 'assist'],
  ['signup'],
  ['article-writing', 'media'],
  ['content-admin', 'admin'],
];

/**
 * The runs `playwright test --list` counts in each project, skipped ones included. A ceiling: a
 * change that needs more raises it here, in sight of its review, after the four rules of
 * docs/architecture/testing.md § End-to-end flows. Bytes per spec and specs per suite are bounded
 * too, and the suite doubled in seven weeks within both. From 800 to 810 for the row block: four
 * examples in two languages, and one run for its measures. From 810 to 811 for the sending domain
 * of a site's newsletters: one flow, in one language per project. From 811 to 815 for the carousel: two
 * more examples of the gallery in two languages; its flow replaced the one of the scrolling row.
 * From 815 to 816 for a podcast: one flow, from its first screen to withdrawal. From 816
 * to 817 for a closed site: one flow, from the fixed page to opening and closing. From 817 to 818
 * for the announcement bar: one flow, from switching on to off, on a site of its own. From 818 to
 * 819 for the way from the admin to the site: one flow, open and closed, on a site of its own. From
 * 819 to 820 for words taken out, cut or formatted: one flow, from the first change to the site.
 * From 820 to 821 for where a list screen starts: one run over eight lists, each one number.
 * From 821 to 822 for a second login step: one flow, from one step to the way back in with two.
 * From 822 to 823 for the examples a new site starts with: one walk over every page of two such
 * sites.
 * From 823 to 824 for the visits of a site: one flow over the three ways of not knowing, the
 * numbers and a dashboard that does not wait, which only a page with and without a script shows.
 * From 824 to 825 for clearing the examples of a new site: one flow, from the label to a public
 * site without them, on a site of its own.
 * From 825 to 826 for the first steps on a new site: one flow, from an empty list through the door
 * of the closed site to putting the block away and back, on a site of its own.
 * From 826 to 827 for the announcement bar in the admin: one flow, from choosing where it leads to
 * the site and off again, on a site of its own.
 * From 827 to 828 for following a podcast by mail: one consent flow on a page that had none, from
 * switching it on through the double opt-in to one mail for an episode that two lists hear of.
 * From 828 to 829 for an article whose text is replaced: one flow over typing, pasting, copying
 * and cutting, each saved, with the other language untouched.
 * From 829 to 837 for the block that features a podcast: four examples in two languages; its flow
 * runs inside the one of a podcast.
 * From 837 to 838 for a browser that never asks before unsaved input goes: one flow over the edit
 * screen and the settings, by a link and by a form, which no other run does without `beforeunload`.
 * From 838 to 839 for the paywall in the admin: one flow, each form and each refusal, and closing
 * articles in bulk, on a site of its own.
 * From 839 to 840 for the team's bar on a site: one flow, from an edit screen to the page and back
 * through the bar, beside what a visitor gets, on a site of its own.
 * From 840 to 841 for the panel beside a list, a page pattern of its own in the catalogue.
 */
export const MAX_RUNS = 841;

/** The Playwright arguments for shard `plan`, counted from one; null when there is no such shard. */
export const specsOf = (plan) =>
  SHARDS[Number(plan) - 1]?.map((name) => `e2e/${name}.spec.ts`) ?? null;

/** Splits `--plan=<n>` from the arguments Playwright gets: `{ plan, rest }`. */
export function readPlan(args) {
  const flag = args.find((arg) => arg.startsWith('--plan='));
  return {
    plan: flag ? flag.slice('--plan='.length) : null,
    rest: args.filter((arg) => arg !== flag),
  };
}

/** Each project over `max` in the output of `playwright test --list`, in words. */
export function overBudget(listing, max = MAX_RUNS) {
  const runs = {};
  for (const [, project] of listing.matchAll(/^\s+\[([\w-]+)\] › /gm))
    runs[project] = (runs[project] ?? 0) + 1;
  if (!Object.keys(runs).length) return ['playwright --list named no test'];
  return Object.entries(runs)
    .filter(([, count]) => count > max)
    .map(
      ([project, count]) =>
        `${count} runs in ${project}, budget ${max}: prune by the four rules in ` +
        'docs/architecture/testing.md § End-to-end flows, or raise MAX_RUNS in ' +
        'scripts/e2e/shards.mjs and say why in the PR'
    );
}
