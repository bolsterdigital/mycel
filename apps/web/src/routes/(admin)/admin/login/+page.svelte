<!-- The page before the IdP (brief admin-entry § 1-2, 9): the product, why you are here when an
     admin page sent you, which host you log in at, and one button. The button is a link with
     `start` and the path to return to, so it works without JavaScript; +page.server.ts then does
     the redirect it always did. Not a form: the admin's CSP `form-action 'self'` also covers the
     redirect to the IdP that follows a form submission, and the browser would stop there. Without
     a configured issuer it says so instead of offering a button that would fail. Language follows
     the browser until the operator chooses one. A site that asks for a second login step sends an
     operator who used one here as well (ADR 015 rule 10): then the title and text say that, and
     what to do when the login service does not ask for one. A login nobody invited to a site
     comes back here too: then it says that nothing was stored and offers another account. Sent here by an admin page, it loads
     session-restore.js, which marks the editor input that post carried as not arrived, so the
     edit screen can put it back after the login. -->
<script lang="ts">
  import AdminScript from '#lib/admin/trusted/AdminScript.svelte';
  import { Button, SystemState } from '#lib/admin/ui/index.js';
  import { fill, ui } from '../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const title = $derived(
    t(
      data.noAccount
        ? 'admin.login.noAccount.title'
        : data.secondStep
          ? 'admin.login.secondStep.title'
          : 'admin.login.title'
    )
  );
</script>

<svelte:head>
  <title>{title} · {t('admin.title')}</title>
  {#if data.sentHere}<AdminScript src="/_admin/session-restore.js" />{/if}
</svelte:head>

<SystemState kind="signed-out" {title} page>
  {#if data.sentHere}
    <p data-restore-return={data.returnTo}>
      {t(data.secondStep ? 'admin.login.secondStep.body' : 'admin.login.reason.return')}
    </p>
  {/if}
  {#if data.noAccount}
    <p>{t('admin.login.noAccount.body')}</p>
  {:else if data.idp && data.secondStep}
    <p>{fill(t('admin.login.secondStep.help'), { idp: data.idp })}</p>
  {:else if data.idp}
    <p>{fill(t('admin.login.how'), { idp: data.idp })}</p>
  {:else}
    <p>{t('admin.login.notConfigured')}</p>
  {/if}
  {#snippet action()}
    {#if data.idp}
      <Button href={data.start}
        >{t(
          data.noAccount
            ? 'admin.login.noAccount.other'
            : data.secondStep
              ? 'admin.login.again'
              : 'admin.login.submit'
        )}</Button
      >
    {/if}
  {/snippet}
</SystemState>
