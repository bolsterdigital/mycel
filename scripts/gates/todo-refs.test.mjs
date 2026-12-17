// References to the private planning board (`TODO #n`, or a bare `#n` or an item key `MY-n` in a
// comment) in packages/, apps/, scripts/, docker/ and .github/, and item keys anywhere in docs/adr,
// docs/architecture and the README, only go down: each file against
// scripts/gates/todo-refs.baseline.json. Those docs hold no `TODO #n` at all. A reader of this
// public repository cannot follow such a number; the constraint belongs in the comment and the
// history in git. Run by `npm run lint:infra`, offline.
// Rejected: one total (a removed reference and a new one elsewhere cancel out silently),
// rewriting all of them at once (the replacement waits on a maintainer decision), and counting
// `MY-n` in code as well (a test title or fixture string is not a note to a reader).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gitFiles, ratchet, readJson, ROOT } from '../lib/repo.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const BASELINE = 'scripts/gates/todo-refs.baseline.json';
const REF = /TODO #\d/g;
/** A bare `#n`. `PR #n` is a public number a reader can follow, and `&#n;` is an entity. */
const NUMBER = /(?<![\w&/#-])(?<!PRs? )(?<!TODO )#\d{1,3}\b/;
/** An item key on the board, `MY-304`. Not after a letter or a hyphen (`ARMY-1`, `X-MY-1`). */
const KEY = /(?<![\w-])MY-\d+\b/;
/** A bare number or an item key: what counts inside a comment. */
const NOTE = new RegExp(`${NUMBER.source}|${KEY.source}`);
/** The same note after a comment marker on its line, so a colour or an anchor does not count. */
const BARE = new RegExp(
  String.raw`(?:^\s*(?:\*|#)|\/\/|\/\*|<!--|\s#\s).*?(?:` + NOTE.source + ')'
);
/** Markdown is prose throughout: an item key counts on any line, a bare `#n` is left to review. */
const isProse = (path) => path.endsWith('.md');

/**
 * The comment forms that run over lines, per kind of file, and whether they only open in code (an
 * apostrophe in Svelte markup is no string). Only there: `/*` in a YAML path or a
 * shell glob opens nothing. An opener after a path, a bracket or a quote is a glob as well
 * (`packages/*`, `[tenant]/*`, `${id}/**`).
 */
const blockComments = (path) => [
  ...(/\.(?:[cm]?[jt]s|css|svelte)$/.test(path) ? [[/(?<![\w*'"`/.\]})-])\/\*/, '*/', true]] : []),
  ...(/\.(?:svelte|html)$/.test(path) ? [[/<!--/, '-->', false]] : []),
];

/**
 * `line` with its strings, templates and line comment blanked, same length, so an opener found in
 * it sits at the same index in `line`. One line at a time: a template over lines or a regex
 * literal with a quote in it can still fool it, which only ever hides an opener. CSS has no line
 * comment, and `//` there is a URL. Rejected: a real tokenizer per language, for a ratchet.
 */
function code(line, path) {
  let out = '';
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === '\\') ((out += '  '), i++);
      else if (c === quote) ((out += c), (quote = null));
      else out += ' ';
    } else if (c === "'" || c === '"' || c === '`') ((out += c), (quote = c));
    else if (c === '/' && line[i + 1] === '/' && !path.endsWith('.css'))
      return out.padEnd(line.length);
    else out += c;
  }
  return out;
}

/**
 * The lines with a bare number or an item key: after a marker, anywhere inside an open block
 * comment, and for an item key anywhere in prose.
 */
function bareRefs(text, path) {
  const forms = blockComments(path);
  const prose = isProse(path);
  let close = null;
  let n = 0;
  for (const line of text.split('\n')) {
    let hit = (BARE.test(line) && close === null) || (prose && KEY.test(line));
    let rest = line;
    while (rest) {
      if (close !== null) {
        const end = rest.indexOf(close);
        if (NOTE.test(end < 0 ? rest : rest.slice(0, end))) hit = true;
        if (end < 0) break;
        rest = rest.slice(end + close.length);
        close = null;
        // After a closer the line is code again, and a marker there counts.
        if (BARE.test(rest)) hit = true;
      } else {
        const scan = code(rest, path);
        const open = forms
          .map(([opener, closer, inCode]) => ({
            match: (inCode ? scan : rest).match(opener),
            closer,
          }))
          .filter(({ match }) => match)
          .sort((a, b) => a.match.index - b.match.index)[0];
        if (!open) break;
        rest = rest.slice(open.match.index + open.match[0].length);
        close = open.closer;
      }
    }
    if (hit) n++;
  }
  return n;
}

/**
 * `{ path: count }` of every text file in `paths` with at least one reference. A NUL byte is how
 * git itself tells a binary: a font or a photo holds `#1` by chance, and no reader sees it.
 */
export function countRefs(paths, read) {
  const counts = {};
  for (const p of paths) {
    const text = read(p);
    if (text.includes('\0')) continue;
    const n = (text.match(REF) ?? []).length + bareRefs(text, p);
    if (n) counts[p] = n;
  }
  return counts;
}

const tracked = gitFiles() ?? [];
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

/** ADRs, architecture docs and the README: prose a reader of the repository is sent to. */
const isPublicDoc = (p) => /^docs\/(adr|architecture)\/.*\.md$/.test(p) || p === 'README.md';

test('references to the private board in code, scripts, workflows and docs only go down', () => {
  const paths = tracked.filter(
    (p) => /^(packages|apps|scripts|docker|\.github)\//.test(p) || isPublicDoc(p)
  );
  assert.ok(paths.length > 100, 'found the sources');
  const { grew, shrank, stale } = ratchet(
    countRefs(paths, read),
    { ceilings: readJson(BASELINE) },
    0
  );
  assert.deepEqual(grew, [], 'name the constraint instead of a private TODO number');
  assert.deepEqual(shrank, [], `fewer references: lower these entries in ${BASELINE}`);
  assert.deepEqual(stale, [], `no references left: remove these entries from ${BASELINE}`);
});

test('ADRs, architecture docs and the README hold no TODO number', () => {
  const paths = tracked.filter(isPublicDoc);
  // Prose has no comment marker to go by, so a bare number there is left to review; an item key
  // is unambiguous and goes down with the code above.
  assert.deepEqual(
    paths.filter((p) => read(p).match(REF)),
    []
  );
});

test('a bare number counts in a comment, not as a public PR, a colour or an entity', () => {
  const count = (text) => countRefs(['a.ts'], () => text)['a.ts'] ?? 0;
  assert.equal(count('// the menu (#87) collapses'), 1);
  assert.equal(count('  * #51: a refusal is a code'), 1);
  assert.equal(count('<!-- see #12 -->'), 1);
  assert.equal(count('# the worker (#34) drains'), 1);
  assert.equal(count('// PR #28 and PRs #175'), 0);
  assert.equal(count("const color = '#123';"), 0);
  assert.equal(count('<a href="#12">&#39;</a>'), 0);
});

test('an item key counts in a comment and in prose, not in code', () => {
  const count = (text, path = 'a.ts') => countRefs([path], () => text)[path] ?? 0;
  assert.equal(count('// the share card (MY-304) waits'), 1);
  assert.equal(count('/*\n * since MY-266 PR F\n */\nconst a = 1;'), 1);
  assert.equal(count('<!--\n  footer (MY-273)\n-->', 'a.svelte'), 1);
  assert.equal(count('# expire the archives (MY-317)', 'a.yml'), 1);
  assert.equal(count('// MY-1 and MY-2 on one line'), 1);
  assert.equal(count('Since MY-266 the header stands in a pair.', 'a.md'), 1);
  // Code: a test title, a fixture, an identifier; and keys of another board or word.
  assert.equal(count("test('puts labels inside fields (MY-341)', () => {});"), 0);
  assert.equal(count("const key = 'MY-12';\nconst army = 'ARMY-1';"), 0);
  assert.equal(count('// ARMY-12 and X-MY-3 and MY-'), 0);
  assert.equal(count('<p>MY-12</p>', 'a.svelte'), 0);
});

test('a bare number on a later line of a block comment counts, and only inside it', () => {
  const count = (text, path = 'a.ts') => countRefs([path], () => text)[path] ?? 0;
  assert.equal(count('/*\n * see (#999)\n */\nconst a = 1;'), 1);
  assert.equal(count('/**\n  the menu (#87)\n  and (#88)\n*/'), 2);
  assert.equal(count('<!--\n  Page header (#999)\n-->', 'a.svelte'), 1);
  assert.equal(count('/* one */\n.a { color: #123; }', 'a.css'), 0);
  assert.equal(count('/*\n closed */ .a { color: #123; }', 'a.css'), 0);
  assert.equal(count('<!-- one -->\n<a href="x">#12</a>', 'a.svelte'), 0);
  assert.equal(count('/*\n PR #28\n*/'), 0);
  // Not a comment here: a glob in a string, a path in YAML, an HTML comment in TypeScript.
  assert.equal(count("const g = 'packages/*';\nconst c = '#123';\nconst d = 'x #12';"), 0);
  assert.equal(count('paths:\n  - /*\nname: (#12)', 'a.yml'), 0);
  assert.equal(count("const h = '<!--';\nconst d = 'x #12';"), 0);
});

test('an opener in a line comment, a string or a template opens nothing', () => {
  const count = (text, path = 'a.ts') => countRefs([path], () => text)[path] ?? 0;
  assert.equal(count("// /admin/[tenant]/*: a redirect\nconst colour = '#123';"), 0);
  assert.equal(count("await page.route(`**/media/${id}/**`, abort);\nconst c = '#123';"), 0);
  assert.equal(count("count('paths:\\n  - /*\\nname', 'a.yml');\nconst c = '#123';"), 0);
  assert.equal(count("const u = 'https://x/*';\nconst c = '#123';"), 0);
  // A real opener after code or after a string still opens.
  assert.equal(count("const a = 'x'; /*\n see (#9)\n*/"), 1);
});

test('a marker after a closer on the same line counts', () => {
  const count = (text, path = 'a.ts') => countRefs([path], () => text)[path] ?? 0;
  assert.equal(count('/*\n x */ // (#9)'), 1);
  assert.equal(count('/*\n x */ /* (#9) */'), 1);
  assert.equal(count('<!--\n x --> <!-- (#9) -->', 'a.svelte'), 1);
  assert.equal(count("<p>Don't</p> <!--\n  (#9)\n-->", 'a.svelte'), 1);
});

test('a binary file holds no reference, whatever its bytes spell', () => {
  assert.deepEqual(
    countRefs(['font.ttf', 'a.ts'], (p) => (p === 'a.ts' ? '// (#1)' : '\0// (#1) TODO #2')),
    { 'a.ts': 1 }
  );
});

test('a new reference and a removed one are both reported', () => {
  const counts = countRefs(
    ['a.ts', 'b.ts', 'c.ts'],
    (p) => ({ 'a.ts': '// TODO #1 and TODO #2', 'b.ts': 'none', 'c.ts': '// TODO #3' })[p]
  );
  assert.deepEqual(counts, { 'a.ts': 2, 'c.ts': 1 });
  assert.deepEqual(ratchet(counts, { ceilings: { 'a.ts': 1, 'c.ts': 2, 'd.ts': 1 } }, 0), {
    grew: ['a.ts: 2 (ceiling 1)'],
    shrank: ['c.ts: 1 (ceiling 2)'],
    stale: ['d.ts: 0, within 0; remove the ceiling'],
  });
});
