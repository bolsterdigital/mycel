// What the two ends of the bar over an admin screen show: the site, the language of its content, the
// way to the site, the notifications and the account. The shell ([tenant]/+layout.svelte) says it
// once; TopBar draws it on an ordinary screen, ItemBar around the actions of an edit screen, and
// MenuTop in the menu on a phone. The head of that menu reads here what it is (dreamkit/MenuHead).
//
// A context, because an edit screen has to draw its own bar. A layout renders before its page, so on
// the server nothing a page holds can still reach a bar the shell has drawn, and without JavaScript
// that is the only bar there is. Outside the shell (a unit test) there is no context and no ends.
// Rejected: a bar in the shell that a script fills from the page (without it Save is missing), and
// these values as props of every edit screen, which has nothing to do with them.
import { getContext, setContext, type ComponentProps } from 'svelte';
import type OperatorAvatar from '../OperatorAvatar.svelte';

export interface Shell {
  /** The admin's own language. */
  locale: string;
  /** `/admin/<site>`, where every link in the bar starts. */
  base: string;
  /** The address of this screen, for the link that leads to it. */
  path: string;
  siteName: string;
  /** The first language of the site, and so of its name: where a long word in it may break. */
  siteLocale: string;
  /** The site is not public yet, which every screen says. */
  closed: boolean;
  /** The site, or on an edit screen the item itself where it is live. Null: nothing to open. */
  view: { href: string; item: boolean } | null;
  /** The language that lists and editors follow; null with one, and where the item has a switch. */
  content: { current: string; locales: readonly string[]; back: string } | null;
  account: ComponentProps<typeof OperatorAvatar>;
  /** How many notifications are new; null for a member who has no list of them. */
  unread: number | null;
  /** This installation shows the menu of the Dreamkit services (ADMIN_DREAMKIT_MENU). */
  dreamkit: boolean;
}

/** Exported for the test of one part, which has no shell around it. */
export const SHELL = Symbol('admin shell');

/** A function, so that what it reads stays reactive for the components that call it. */
export const setShell = (shell: () => Shell) => setContext(SHELL, shell);
export const getShell = (): (() => Shell) | undefined => getContext(SHELL);
