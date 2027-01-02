<!-- A mail as it would arrive, and where its words come from. -->
<script lang="ts">
  import type { ResolvedFormMail } from '@mycel/core';
  import { ui } from '../../../../i18n/index.js';

  let { copy, locale }: { copy: ResolvedFormMail; locale: string } = $props();
  const t = $derived(ui(locale));
</script>

<p><strong>{copy.subject}</strong></p>
<p class="ui-prose">{copy.text}</p>
<p>
  {t('admin.forms.source')}: {t(`admin.forms.${copy.sources.subject}`)}, {t(
    `admin.forms.${copy.sources.text}`
  )}
</p>
