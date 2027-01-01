// The question as the shell serves it: in the operator's language, with staying first and nothing
// beside the two answers. And that no screen can hold input and forget the script that asks. What
// opens it, and that the answers do what they say, is seen in the browser (e2e/lib/admin/leave.ts).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import LeaveQuestion from './LeaveQuestion.svelte';

const WEB = fileURLToPath(new URL('../../../../../', import.meta.url));

describe('LeaveQuestion', () => {
  it.each([
    ['nl', 'Weggaan zonder opslaan?', ['Blijven', 'Weggaan zonder opslaan']],
    ['en', 'Leave without saving?', ['Stay', 'Leave without saving']],
  ])('asks in %s and has no button beside its answers', (locale, title, answers) => {
    const served = render(LeaveQuestion, { props: { locale } }).body;
    const body = served.replace(/<!--[^]*?-->/g, '');
    expect(body).toContain(`<h2 id="leave-question-title">${title}</h2>`);
    const buttons = [...body.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)];
    expect(buttons.map(([, , words]) => words)).toEqual(answers);
    expect(buttons[0]![1]).toMatch(/class="ui-button primary".* autofocus/);
    for (const [, attributes] of buttons) expect(attributes).toContain('form="leave-answer"');
    expect(body).toMatch(/<form id="leave-answer" method="dialog">/);
  });

  it('has its script wherever something objects to leaving', () => {
    const objecting = ['src', 'static/_admin']
      .flatMap((folder) => readdirSync(join(WEB, folder), { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile() && /(?<!\.test)\.(ts|js|svelte)$/.test(entry.name))
      .map((entry) => join(entry.parentPath, entry.name))
      .map((path) => ({ file: relative(WEB, path), text: readFileSync(path, 'utf8') }))
      .filter(({ text }) => /\(\s*'beforeunload'|onbeforeunload\s*=/.test(text));
    expect(objecting.length).toBeGreaterThan(3);
    const without = objecting.filter(({ text }) => !/['"][./_a-z]*\/leave\.js['"]/.test(text));
    expect(without.map(({ file }) => file).sort()).toEqual([
      // On the edit screen, whose script brings it.
      'src/lib/admin/article-place/EpisodeAudio.svelte',
      'static/_admin/leave.js',
    ]);
  });
});
