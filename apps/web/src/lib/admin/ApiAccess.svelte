<!-- Settings, API access (#101): the site's API keys, moved from Members because members are
     people. Creating a key happens in a dialog with the role picker without
     Administrator (a key never holds tenant:admin); its token is shown once, in KeyReveal, in the
     response to the post that made it. Each key is a card with its role on one line and prefix
     and dates side by side under it (`ui-meta inline`, #113), and revoking asks in the card. The forms post to the site settings page with `?section=api`, so
     the answer shows this section again. -->
<script lang="ts">
  import type { ApiKeyView, Role } from '@mycel/core';
  import {
    Actions,
    Badge,
    Button,
    Card,
    ConfirmAction,
    Dialog,
    Field,
    KeyReveal,
    Moment,
    Notice,
    RolePicker,
    SettingsSection,
  } from '#lib/admin/ui/index.js';
  import { formatMoment } from './format.js';
  import { fill, ui, refusalCopy } from '../../i18n/index.js';

  let {
    keys,
    roles,
    capabilities,
    locale,
    timeZone,
    relative,
    form,
  }: {
    keys: readonly ApiKeyView[];
    roles: readonly Role[];
    capabilities: readonly string[];
    locale: string;
    timeZone: string;
    /** `false` is the operator's choice of always the full date. */
    relative: boolean;
    form: Record<string, unknown> | null | undefined;
  } = $props();

  const t = $derived(ui(locale));
  // A key has no screen of its own, so its card keeps the time.
  const now = new Date();
  const when = (iso: string) => formatMoment(iso, { locale, zone: timeZone, now, relative });
  /** A key the host issued stops by itself; there is nothing left to revoke then. */
  const ended = (key: ApiKeyView) =>
    key.expiresAt !== null && Date.parse(key.expiresAt) <= Date.now();
  const failed = $derived(form && typeof form.error === 'string' ? form : null);
  const revoked = $derived(form?.action === 'revokeKey' && 'done' in form);
  const token = $derived(
    form && typeof form.token === 'string'
      ? { token: form.token, name: String(form.keyName ?? '') }
      : null
  );
</script>

{#if failed}
  <Notice tone="error" title={t('error.summary.title')}>
    <p>
      {refusalCopy(t, failed)}
    </p>
  </Notice>
{/if}
{#if revoked}
  <Notice tone="success"><p>{t('admin.done.revoked')}</p></Notice>
{/if}
{#if token}
  <KeyReveal
    id="new-key"
    title="{t('admin.keys.token.title')}: {token.name}"
    value={token.token}
    {locale}
  >
    <p>{t('admin.keys.token.body')}</p>
  </KeyReveal>
{/if}

<SettingsSection id="site-api" title={t('admin.access.title')}>
  <p>{t('admin.access.intro')}</p>
  <Actions>
    <Dialog
      id="create-key"
      title={t('admin.keys.create.title')}
      trigger={t('admin.keys.create.title')}
      variant="primary"
      {locale}
    >
      <form method="post" action="?section=api&/createKey" class="ui-fields">
        <Field
          id="key-name"
          size="m"
          name="name"
          type="text"
          required
          maxlength={100}
          label={t('admin.keys.create.name')}
          {locale}
        />
        <RolePicker id="key" {locale} {roles} {capabilities} />
        <p class="ui-hint">{t('admin.keys.create.hint')}</p>
        <Actions>
          <Button>{t('admin.keys.create.submit')}</Button>
        </Actions>
      </form>
    </Dialog>
  </Actions>
  {#if keys.length === 0}
    <p>{t('admin.keys.none')}</p>
  {/if}
  {#each keys as key (key.id)}
    <form method="post" action="?section=api&/revokeKey" class="ui-card-form">
      <Card title={key.name}>
        {#if key.revokedAt}
          <ul class="ui-badges">
            <li><Badge tone="error">{t('admin.keys.revoked')}</Badge></li>
          </ul>
        {:else if ended(key)}
          <ul class="ui-badges">
            <li><Badge tone="neutral">{t('admin.keys.expired')}</Badge></li>
          </ul>
        {/if}
        <div class="ui-meta-host">
          <dl class="ui-meta inline">
            <div class={[key.role === 'custom' && 'wide']}>
              <dt>{t('admin.keys.role')}</dt>
              <dd>
                {key.role === 'custom'
                  ? fill(t('admin.role.customSet'), { list: key.capabilities.join(', ') })
                  : t(`admin.role.${key.role}` as const)}
              </dd>
            </div>
            <div>
              <dt>{t('admin.keys.prefix')}</dt>
              <dd><code>{key.prefix}</code></dd>
            </div>
            <div>
              <dt>{t('admin.keys.created')}</dt>
              <dd><Moment at={when(key.createdAt)} /></dd>
            </div>
            <div>
              <dt>{t('admin.keys.lastUsed')}</dt>
              <dd>
                {#if key.lastUsedAt}<Moment at={when(key.lastUsedAt)} />{:else}{t(
                    'admin.keys.never'
                  )}{/if}
              </dd>
            </div>
            {#if key.expiresAt}
              <div>
                <dt>{t('admin.keys.expires')}</dt>
                <dd><Moment at={when(key.expiresAt)} /></dd>
              </div>
            {/if}
            {#if key.revokedAt}
              <div>
                <dt>{t('admin.keys.revoked')}</dt>
                <dd><Moment at={when(key.revokedAt)} /></dd>
              </div>
            {/if}
          </dl>
        </div>
        {#if !key.revokedAt && !ended(key)}
          <input type="hidden" name="id" value={key.id} />
          <!-- The card title shows the name; the confirmation's accessible names repeat it, so
               each row's controls stay distinct without an unbreakable name in a visible label
               (a key name has no break opportunity; WCAG 2.5.3). -->
          <Actions>
            <ConfirmAction
              label={t('admin.keys.revoke')}
              question={t('admin.keys.revokeQuestion')}
              confirm={t('admin.keys.revokeConfirm')}
              name={key.name}
            />
          </Actions>
        {/if}
      </Card>
    </form>
  {/each}
</SettingsSection>
