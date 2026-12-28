// What the publication panel offers in every state of a language, for whoever may publish and for a
// writer who may not: what is there now, and what appears once the form holds something unsaved.
// Beside each stand the words of the button that opens the panel, because the two are drawn from
// the same state in two places. The marks that make the difference are the stylesheet's; that they
// work is seen in the browser (e2e/lib/content-admin).
import { describe, expect, it } from 'vitest';
import type { ComponentProps } from 'svelte';
import { render } from 'svelte/server';
import PublicationActions, { offerOf } from './PublicationActions.svelte';
import PublicationButton from './PublicationButton.svelte';

type Props = ComponentProps<typeof PublicationActions>;

const editor = { canWrite: true, canPublish: true };
const writer = { canWrite: true, canPublish: false };
const reader = { canWrite: false, canPublish: false };

const draft = { locale: 'nl', href: null, live: null, changes: false, pin: null, review: null };
const live = { ...draft, href: '/buurtfeest', live: { when: 'today' } };
const pinned = (latest: boolean) => ({ pin: { revision: { latest } } });

const text = (html: string) =>
  html
    .replace(/<!--[^]*?-->/g, '')
    .replace(/<[^>]+>/g, '')
    .trim();

/** The panel's posts by the action they name, in order; `typed` waits for something unsaved. */
const panel = (state: Props['state'], member: Props['member']) => {
  const { body } = render(PublicationActions, {
    props: { locale: 'nl', state, member, action: (name: string) => `?/${name}` },
  });
  return [...body.matchAll(/<button([^>]*)>([^]*?)<\/button>/g)].map(([, attributes, label]) => ({
    name: /formaction="\?\/(\w+)"/.exec(attributes!)![1]!,
    label: text(label!),
    typed: attributes!.includes('data-when="typed"'),
  }));
};
const now = (posts: ReturnType<typeof panel>) => posts.filter((p) => !p.typed).map((p) => p.name);
const all = (posts: ReturnType<typeof panel>) => posts.map((p) => p.name);

const states: [string, Props['state'], { editor: string[]; writer: string[] }][] = [
  ['a draft', draft, { editor: ['publish'], writer: ['offer'] }],
  [
    'a planned draft',
    { ...draft, ...pinned(true) },
    { editor: ['publish', 'unschedule'], writer: [] },
  ],
  [
    'a draft planned at an older version',
    { ...draft, ...pinned(false) },
    { editor: ['publish', 'repin', 'unschedule'], writer: ['offer'] },
  ],
  ['everything online', live, { editor: [], writer: [] }],
  ['saved changes', { ...live, changes: true }, { editor: ['publish'], writer: ['offer'] }],
  [
    'planned changes',
    { ...live, changes: true, ...pinned(true) },
    { editor: ['publish', 'unschedule'], writer: [] },
  ],
  [
    'changes planned at an older version',
    { ...live, changes: true, ...pinned(false) },
    { editor: ['publish', 'repin', 'unschedule'], writer: ['offer'] },
  ],
  [
    'online, and planned once more',
    { ...live, ...pinned(true) },
    { editor: ['unschedule'], writer: [] },
  ],
];

describe('PublicationActions', () => {
  it.each(states)('%s: what is saved', (_, state, posts) => {
    expect(now(panel(state, editor))).toEqual(posts.editor);
    expect(now(panel(state, writer))).toEqual(posts.writer);
  });

  // A save makes a version that is neither online nor planned, so that is what typing leads to.
  it.each(states)('%s: with something typed, as after a save', (_, state) => {
    const saved = { ...state, changes: !!state.live, pin: state.pin && pinned(false).pin };
    for (const member of [editor, writer])
      expect(all(panel(state, member))).toEqual(now(panel(saved, member)));
  });

  it.each(states)('%s: the panel can do what its button says', (_, state) => {
    const { body } = render(PublicationButton, { props: { panel: 'panel', locale: 'nl', state } });
    const [saved, typed = saved] = [...body.matchAll(/data-when="\w+">([^<]*)</g)].map((m) => m[1]);
    const publish = panel(state, editor).find((p) => p.name === 'publish')!;
    expect(typed ?? text(body)).toBe(`${publish.label}…`);
    expect(publish.typed, 'waits only while everything is online').toBe(saved === 'Gepubliceerd');
  });

  it('offers nothing twice, and nothing to someone who may not write', () => {
    const offered = { ...live, changes: true, review: { note: null } };
    expect(offerOf(offered, writer)).toBeNull();
    expect(all(panel(offered, writer))).toEqual(['withdrawOffer']);
    expect(all(panel(draft, reader))).toEqual([]);
  });
});
