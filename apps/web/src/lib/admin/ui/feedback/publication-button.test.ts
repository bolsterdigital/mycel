// What the edit bar's publication button says and how loud it is in every state the server knows,
// as served without a script. Its two sets of words and its weight switch in the stylesheet on the
// form's own mark that someone typed; that is seen in the browser (e2e/lib/content-admin).
import { describe, expect, it } from 'vitest';
import type { ComponentProps } from 'svelte';
import { render } from 'svelte/server';
import PublicationButton from './PublicationButton.svelte';

type State = ComponentProps<typeof PublicationButton>['state'];

const draft = { live: null, changes: false, pin: null };
const live = { ...draft, live: { when: 'today' } };
const pinned = (latest: boolean) => ({ pin: { revision: { latest } } });

/** Its words now, those it turns to once someone types, and whether it is quiet until then. */
const button = (state: State, locale = 'nl') => {
  const { body } = render(PublicationButton, { props: { panel: 'publication', locale, state } });
  const when = (which: string) => new RegExp(`data-when="${which}">([^<]*)<`).exec(body)?.[1];
  const words = body
    .replace(/<!--[^]*?-->/g, '')
    .replace(/<[^>]+>/g, '')
    .trim();
  return {
    body,
    now: when('saved') ?? words,
    typed: when('typed') ?? words,
    quiet: /data-settled="(\w+)"/.exec(body)?.[1] ?? null,
  };
};

describe('PublicationButton', () => {
  it.each<[string, State, string, string, string | null]>([
    ['a draft', draft, 'Publiceren…', 'Publiceren…', null],
    [
      'a draft planned at an older version',
      { ...draft, ...pinned(false) },
      'Publiceren…',
      'Publiceren…',
      null,
    ],
    ['a planned draft', { ...draft, ...pinned(true) }, 'Ingepland', 'Publiceren…', 'saved'],
    ['everything online', live, 'Gepubliceerd', 'Wijzigingen publiceren…', 'saved'],
    [
      'saved changes',
      { ...live, changes: true },
      'Wijzigingen publiceren…',
      'Wijzigingen publiceren…',
      null,
    ],
    [
      'changes planned at an older version',
      { ...live, changes: true, ...pinned(false) },
      'Wijzigingen publiceren…',
      'Wijzigingen publiceren…',
      null,
    ],
    [
      'planned changes',
      { ...live, changes: true, ...pinned(true) },
      'Ingepland',
      'Wijzigingen publiceren…',
      'saved',
    ],
    [
      'online, and planned once more',
      { ...live, ...pinned(true) },
      'Gepubliceerd',
      'Wijzigingen publiceren…',
      'saved',
    ],
    ['no version in this language', undefined, 'Publicatie', 'Publicatie', 'always'],
  ])('%s', (_, state, now, typed, quiet) => {
    expect(button(state)).toMatchObject({ now, typed, quiet });
  });

  it('opens the panel in every state, described by its heading', () => {
    for (const state of [draft, live, { ...draft, ...pinned(true) }, undefined])
      expect(button(state).body).toMatch(
        /<a class="ui-button primary ui-publication-button" href="#publication"[^>]* aria-describedby="publication-heading"/
      );
  });

  it('speaks the language of the admin', () => {
    expect(button(live, 'en')).toMatchObject({ now: 'Published', typed: 'Publish changes…' });
  });
});
