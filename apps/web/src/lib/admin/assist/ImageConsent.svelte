<!-- A site's consent to the processor that looks at its images, apart from the one for its texts
     and with its own save: each names its own processor and its own data. Ticked is consent to the
     processor shown; another processor shows it unticked. Rejected: a third tick in the form for
     texts, where saving one would touch the other. -->
<script lang="ts">
  import { Checkbox, MetaList, SettingsSection } from '#lib/admin/ui/index.js';
  import { ui } from '../../../i18n/index.js';
  import { processorName } from './processor.js';

  let {
    action,
    provider,
    consentedProvider,
    saved,
    locale,
  }: {
    action: string;
    provider: string;
    consentedProvider: string | null;
    saved: boolean;
    locale: string;
  } = $props();
  const t = $derived(ui(locale));
</script>

<SettingsSection
  id="site-assist-images"
  title={t('admin.assist.images.title')}
  description={t('admin.assist.images.about')}
  {action}
  submit={t('admin.assist.images.save')}
  saved={saved ? t('admin.assist.images.saved') : undefined}
  unsaved={t('admin.site.unsaved')}
>
  <MetaList items={[{ term: t('admin.assist.provider'), value: processorName(t, provider) }]} />
  <input type="hidden" name="provider" value={provider} />
  <Checkbox
    id="site-assist-images-consent"
    name="consent"
    label={t('admin.assist.images.consent')}
    checked={consentedProvider === provider}
  />
</SettingsSection>
