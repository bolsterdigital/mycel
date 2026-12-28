<!-- The site's usage against its limits (ADR 015), as on the dashboard widget and the usage
     section of the settings (brief #81 PR 3): one list, so both places count and format alike.
     From 80% of the supporter limit or of the month's mail a standing warning stands above it:
     past a hard limit a new signer or a mail is refused, and nobody watches a number. A soft
     limit (ADR 015 rule 9) refuses nothing, so its warning says growth runs on and, once past
     it, that the site is over; either way the host is who to ask. Video stands beside storage with its own
     limit; the sound and video sent this month is a measure without one. Rejected: a generic component in lib/admin/ui (it knows the usage use case's shape). -->
<script lang="ts">
  import { nearLimit, type TenantUsage } from '@mycel/core';
  import { MetaList, Notice } from '#lib/admin/ui/index.js';
  import { fill, ui, type UiKey } from '../../i18n/index.js';

  let { usage, locale }: { usage: TenantUsage; locale: string } = $props();

  const t = $derived(ui(locale));
  const number = $derived(new Intl.NumberFormat(locale));
  const of = (used: number | string, max: number | string) =>
    fill(t('admin.usage.of'), {
      used: typeof used === 'number' ? number.format(used) : used,
      max: typeof max === 'number' ? number.format(max) : max,
    });
  const bytes = (n: number) =>
    new Intl.NumberFormat(locale, {
      style: 'unit',
      unit: n >= 1024 ** 3 ? 'gigabyte' : 'megabyte',
      maximumFractionDigits: 1,
    }).format(n / (n >= 1024 ** 3 ? 1024 ** 3 : 1024 ** 2));

  // Which wording a limit asks for: over it (soft only), near a soft one, or near a hard one.
  const stage = (near: boolean, soft: boolean, over: number) =>
    soft && over > 0 ? '.over' : near ? (soft ? '.near.soft' : '.near') : null;
  const warnings = $derived.by(() => {
    const { supporters, mail } = usage;
    const out: { key: UiKey; values: Record<string, string> }[] = [];
    const s = stage(nearLimit(supporters.used, supporters.max), supporters.soft, supporters.over);
    if (s)
      out.push({
        key: `admin.usage.supporters${s}`,
        values: { used: number.format(supporters.used), max: number.format(supporters.max) },
      });
    // A mail limit of 0 is mail switched off, not a limit that comes near.
    const m = stage(mail.max > 0 && nearLimit(mail.usedThisMonth, mail.max), mail.soft, mail.over);
    if (m)
      out.push({
        key: `admin.usage.mail${m}`,
        values: {
          used: number.format(mail.usedThisMonth),
          max: number.format(mail.max),
          ceiling: number.format(mail.ceiling ?? mail.max),
        },
      });
    return out;
  });
</script>

{#each warnings as warning (warning.key)}
  <Notice tone="warning" live={false}>
    <p>{fill(t(warning.key), warning.values)}</p>
  </Notice>
{/each}
<MetaList
  items={[
    {
      term: t('admin.usage.supporters'),
      value: of(usage.supporters.used, usage.supporters.max),
    },
    { term: t('admin.usage.mail'), value: of(usage.mail.usedThisMonth, usage.mail.max) },
    {
      term: t('admin.usage.storage'),
      value: of(bytes(usage.storage.usedBytes), bytes(usage.storage.maxBytes)),
    },
    {
      term: t('admin.usage.video'),
      value: of(bytes(usage.video.usedBytes), bytes(usage.video.maxBytes)),
    },
    {
      term: t('admin.usage.traffic'),
      value: bytes(usage.traffic.audioBytesThisMonth + usage.traffic.videoBytesThisMonth),
    },
    {
      term: t('admin.usage.operators'),
      value: of(usage.operators.used, usage.operators.max),
    },
    {
      term: t('admin.usage.customDomains'),
      value: of(usage.customDomains.used, usage.customDomains.max),
    },
  ]}
/>
