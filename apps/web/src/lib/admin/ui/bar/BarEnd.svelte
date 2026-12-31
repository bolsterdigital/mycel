<!-- The end of the bar: the notifications and the account, in the one place every screen has for
     them. They are icons there; the word shows under the pointer and the focus, as in the collapsed
     menu, and is always the accessible name. With `words` they are the first rows of the menu on a
     phone, where the bar has no room for them.
     The bell is a plain link with the number of new ones, also in its name ("Notifications 3 new":
     the visible word and number first, WCAG 2.5.3). There is no live update: the next page shows the
     next count. Rejected: a live badge (polling or a stream for a handful of changes a day). -->
<script lang="ts">
  import Icon from '../Icon.svelte';
  import AccountMenu from './AccountMenu.svelte';
  import { getShell } from './shell.js';
  import { plural, ui } from '../../../../i18n/index.js';

  let { words = false }: { words?: boolean } = $props();
  const read = getShell()!;
  const shell = $derived(read());
  const t = $derived(ui(shell.locale));
  const list = $derived(`${shell.base}/meldingen`);
</script>

<div class="admin-bar-end">
  {#if shell.unread !== null}
    <a
      class={['admin-bell', !words && 'admin-bar-icon']}
      href={list}
      aria-current={shell.path === list ? 'page' : undefined}
      aria-label={shell.unread ? plural(t, 'admin.attention.bell', shell.unread) : undefined}
      data-attention-bell
      ><Icon name="bell" /><span class={[!words && 'admin-bar-word']}
        >{t('admin.attention.title')}</span
      >{#if shell.unread}{' '}<small class="ui-attention-count">{shell.unread}</small>{/if}</a
    >
  {/if}
  <AccountMenu {words} />
</div>
