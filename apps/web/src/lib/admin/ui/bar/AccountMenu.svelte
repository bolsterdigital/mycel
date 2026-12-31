<!-- The operator's own menu: who is signed in, the profile, the other sites and signing out. In the
     bar it is the avatar with a panel over the page (`data-over-page`: nav.js closes it with Escape
     and when the work goes on beside it). With `words` it is a row of the menu on a phone that opens
     in place, not a Fold: it looks like the rows under it. -->
<script lang="ts">
  import Icon from '../Icon.svelte';
  import OperatorAvatar from '../OperatorAvatar.svelte';
  import { getShell } from './shell.js';
  import { ui } from '../../../../i18n/index.js';

  let { words }: { words: boolean } = $props();
  const read = getShell()!;
  const shell = $derived(read());
  const t = $derived(ui(shell.locale));
  const profile = $derived(`${shell.base}/profiel`);
  const current = $derived(shell.path === profile ? 'page' : undefined);
</script>

<details class="admin-account" open={words && !!current} data-over-page={words ? undefined : ''}>
  <summary class={[!words && 'admin-bar-icon']}
    ><OperatorAvatar {...shell.account} /><span class={[!words && 'admin-bar-word']}
      >{t('admin.shell.account')}</span
    >{#if words}<Icon name="chevron-down" />{/if}</summary
  >
  <div class="admin-account-actions">
    {#if shell.account.name}<p><bdi>{shell.account.name}</bdi></p>{/if}
    <p>{shell.account.email}</p>
    <a href={profile} aria-current={current}
      ><Icon name="circle-user" /><span>{t('admin.nav.profile')}</span></a
    >
    <a href="/admin?all"><Icon name="arrow-left-right" /><span>{t('admin.back')}</span></a>
    <form method="post" action="/admin/logout">
      <button type="submit" class="admin-logout"
        ><Icon name="log-out" /><span>{t('admin.logout')}</span></button
      >
    </form>
  </div>
</details>
