<!-- The same saved mail frame as the overview, with a phone-width column and a native anchor. -->
<script lang="ts">
  import { ui } from '../../../i18n/index.js';
  let { locale, mail }: { locale: string; mail: { frame: string; sent: boolean } } = $props();
  const t = $derived(ui(locale));
</script>

<section id="edition-mail" aria-labelledby="edition-mail-title">
  <h2 id="edition-mail-title">{t('admin.email.preview')}</h2>
  <p class="ui-hint">
    {t(
      mail.sent
        ? 'admin.newsletter.workspace.sentPreview'
        : 'admin.newsletter.workspace.savedPreview'
    )}
  </p>
  <iframe
    src={mail.frame}
    title={t('admin.email.preview')}
    sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
  ></iframe>
</section>

<style>
  #edition-mail {
    scroll-margin-block-start: var(--space-3);
  }
  iframe {
    box-sizing: border-box;
    inline-size: min(100%, 390px);
    block-size: 38rem;
    border: 1px solid var(--color-control-border);
    background: white;
  }
</style>
