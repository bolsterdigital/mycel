<script lang="ts">
  import CropProposal from '#lib/admin/assist/CropProposal.svelte';
  import { ui } from '../../../../../../../../i18n/index.js';
  import type { PageProps } from './$types';
  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));
</script>

<CropProposal
  title={t(`admin.assist.crop.${data.place}`)}
  locale={data.locale}
  base="/admin/{data.tenant.slug}"
  back={{ href: data.edit, label: t('admin.assist.back') }}
  crop={data.crop}
  query="&place={data.place}"
  version={data.baseRevisionId}
  effect={t('admin.assist.crop.draft')}
  problem={form?.problem}
/>
