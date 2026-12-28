<!-- What the publication panel lets someone do with one language: publish it, see it on the site,
     move or cancel its planning, or offer it when they may not publish. Each of these saves the
     page's one form first, so while the form holds something unsaved the panel has the actions it
     would have after a save. The server knows only what is saved, so it renders those as well,
     marked `data-when="typed"`; the stylesheet shows them on the two marks that also turn the words
     of the button that opens the panel, so what that button promises is there.
     Rejected: the publish button in every state (with nothing left to publish it does nothing),
     and a script that adds it (without one, a refused save would still leave the panel empty). -->
<script lang="ts" module>
  type State = {
    /** The language of the item this is about. */
    locale: string;
    /** Its address on the site, once it is online. */
    href?: string | null;
    live: unknown;
    changes: boolean;
    pin: { revision: { latest: boolean } } | null;
    review: unknown;
  };
  type Member = { canWrite: boolean; canPublish: boolean };

  /**
   * Whether a member who may write but not publish can offer this language: `now`, as it is saved,
   * or once something is `typed`, when what is saved is already online or planned.
   */
  export const offerOf = (p: State, { canWrite, canPublish }: Member): 'now' | 'typed' | null => {
    if (!canWrite || canPublish || p.review) return null;
    return (!p.live || p.changes) && !p.pin?.revision.latest ? 'now' : 'typed';
  };
</script>

<script lang="ts">
  import './publication-button.css';
  import Button from '../display/Button.svelte';
  import SiteLink from '../nav/SiteLink.svelte';
  import { ui } from '../../../../i18n/index.js';

  let {
    locale,
    state: p,
    member,
    action,
  }: {
    /** The admin's language. */
    locale: string;
    state: State;
    member: Member;
    /** Where the form is posted for the named action. */
    action: (name: string) => string;
  } = $props();
  const t = $derived(ui(locale));
  const offer = $derived(offerOf(p, member));
  /** Planned, at a version older than the newest one saved. */
  const behind = $derived(!!p.pin && !p.pin.revision.latest);
  const when = (now: boolean) => (now ? undefined : 'typed');
</script>

{#if member.canPublish}
  <Button
    data-when={when(!p.live || p.changes || behind)}
    formaction={action('publish')}
    name="locale"
    value={p.locale}
    >{t(p.live ? 'admin.content.action.publishChanges' : 'admin.content.action.publish')}</Button
  >
{/if}
<SiteLink href={p.href} {locale} />
{#if member.canPublish && p.pin}
  <Button
    variant="secondary"
    data-when={when(behind)}
    formaction={action('repin')}
    name="locale"
    value={p.locale}>{t('admin.content.action.repin')}</Button
  >
  <Button variant="secondary" formaction={action('unschedule')} name="locale" value={p.locale}
    >{t('admin.content.action.unschedule')}</Button
  >
{/if}
{#if offer}
  <Button
    data-when={when(offer === 'now')}
    formaction={action('offer')}
    name="locale"
    value={p.locale}>{t('admin.content.review.offer')}</Button
  >
{/if}
{#if member.canWrite && p.review}
  <Button variant="secondary" formaction={action('withdrawOffer')} name="locale" value={p.locale}
    >{t('admin.content.review.withdraw')}</Button
  >
{/if}
