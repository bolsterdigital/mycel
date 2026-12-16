#!/usr/bin/env node
// Copies the drawing core of datavis into src/datavis/, so an update is one command and the copy
// can be checked against its source. datavis is the owner's shared chart layer; Mycel takes its
// core as a copy under this repository's licence and never edits it in place: a change goes to
// datavis first and comes back with the next copy (README.md § Updating).
//
//   node packages/chart/scripts/sync-from-datavis.mjs <datavis checkout> <commit>
//   node packages/chart/scripts/sync-from-datavis.mjs <datavis checkout> --check
//
// The copy differs from the source in two mechanical ways: a first line naming the commit and
// the source path, and relative imports with a `.js` extension, which Node's ESM resolution needs
// and datavis' bundler does not. `--check` reads the commit from those first lines and fails on
// any other difference. It reads the commit with `git show`, never the working tree, so a dirty
// datavis checkout cannot leak into the copy.
// Rejected: a git submodule or a git dependency (datavis is private; this repository is public)
// and translating the copy to English (every update would become a translation).

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The files of datavis `src/lib/` that make up the core, without its tests and its gallery. */
const FILES = [
  'model.ts',
  'huisstijlen.ts',
  'rekenen.ts',
  'taal.ts',
  'teken.ts',
  'kern/element.ts',
  'kern/grafiek.ts',
  'kern/html.ts',
  'kern/index.ts',
  'kern/kader.ts',
  'kern/kleur.ts',
  'kern/tekst.ts',
  'kern/vormen.ts',
  'kern/typen/balans.ts',
  'kern/typen/kerncijfers.ts',
  'kern/typen/lijn.ts',
  'kern/typen/ranglijst.ts',
  'kern/typen/staven.ts',
  'kern/typen/wafel.ts',
];

const TARGET = fileURLToPath(new URL('../src/datavis/', import.meta.url));
const HEADER = /^\/\/ Copied from datavis ([0-9a-f]{7,40}) src\/lib\/(\S+)\. /;

const header = (commit, file) =>
  `// Copied from datavis ${commit} src/lib/${file}. Change it there and copy again (packages/chart/README.md).\n`;

/** Relative specifiers get `.js`: `from './model'` becomes `from './model.js'`. */
const withExtensions = (source) =>
  source.replace(
    /(\bfrom\s+|\bimport\s*\(\s*|^import\s+)(['"])(\.{1,2}\/[^'"]+?)\2/gm,
    (whole, lead, quote, spec) =>
      /\.(js|ts|json)$/.test(spec) ? whole : `${lead}${quote}${spec}.js${quote}`
  );

/** The copy of one file as this script writes it. */
const copyOf = (commit, file, source) => header(commit, file) + withExtensions(source);

const show = (repo, commit, file) =>
  execFileSync('git', ['-C', repo, 'show', `${commit}:src/lib/${file}`], { encoding: 'utf8' });

function written() {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else out.push(posix.relative(TARGET.split('\\').join('/'), path.split('\\').join('/')));
    }
  };
  walk(TARGET);
  return out.sort();
}

function main([repo, arg]) {
  if (!repo || !arg) {
    console.error('usage: sync-from-datavis.mjs <datavis checkout> <commit|--check>');
    process.exit(2);
  }
  if (arg === '--check') {
    const problems = [];
    const commits = new Set();
    const present = written();
    for (const file of FILES) {
      if (!present.includes(file)) {
        problems.push(`${file}: missing`);
        continue;
      }
      const text = readFileSync(join(TARGET, file), 'utf8');
      const m = HEADER.exec(text);
      if (!m || m[2] !== file) {
        problems.push(`${file}: no header naming its source`);
        continue;
      }
      commits.add(m[1]);
      if (text !== copyOf(m[1], file, show(repo, m[1], file)))
        problems.push(`${file}: differs from datavis ${m[1]}`);
    }
    for (const file of present)
      if (!FILES.includes(file)) problems.push(`${file}: not part of the copy`);
    if (commits.size > 1) problems.push(`mixed commits: ${[...commits].join(', ')}`);
    if (problems.length) {
      console.error(problems.join('\n'));
      process.exit(1);
    }
    console.log(`src/datavis is datavis ${[...commits][0]} (${FILES.length} files)`);
    return;
  }
  const commit = execFileSync('git', ['-C', repo, 'rev-parse', '--short=7', arg], {
    encoding: 'utf8',
  }).trim();
  rmSync(TARGET, { recursive: true, force: true });
  for (const file of FILES) {
    const path = join(TARGET, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, copyOf(commit, file, show(repo, commit, file)));
  }
  console.log(`copied ${FILES.length} files from datavis ${commit}; update README.md § Source`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
