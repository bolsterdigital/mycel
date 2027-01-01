<!-- The services of Dreamkit, this one last and marked as where you are: the panel under the head of
     the menu (MenuHead) and, on a phone, the last rows of the menu itself (MenuEnd). Order, addresses
     and words are those of the menu every Dreamkit service shows
     (https://portal.dreamkit.eu/dreamkit-menu/v1/destinations.json); the words stand in the message
     catalogs, as all copy does (ADR 007), so a language added there cannot leave them out.
     The others open beside the admin, as SiteLink does: on a link to another site WebKit does not ask
     about words nobody saved, and they would be gone.
     Rejected: reading that file while the admin runs, which makes every screen depend on another
     service, and the renderer that comes with it, whose row for this service leads to `/`. -->
<script lang="ts">
  import { ui } from '../../../../i18n/index.js';

  let { locale }: { locale: string } = $props();
  const t = $derived(ui(locale));
  const others = $derived([
    {
      href: 'https://portal.dreamkit.eu/',
      label: t('admin.dreamkit.portal'),
      about: t('admin.dreamkit.portal.about'),
    },
    {
      href: 'https://docs.dreamkit.eu/',
      label: t('admin.dreamkit.docs'),
      about: t('admin.dreamkit.docs.about'),
    },
    {
      href: 'https://support.dreamkit.eu/',
      label: t('admin.dreamkit.support'),
      about: t('admin.dreamkit.support.about'),
    },
  ]);
</script>

<nav class="dreamkit-menu__panel" aria-label={t('admin.dreamkit')}>
  <ul>
    {#each others as { href, label, about } (href)}
      <li>
        <a class="dreamkit-menu__service" {href} target="_blank" aria-describedby="new-tab">
          <span class="dreamkit-menu__service-copy">
            <strong>{label}</strong>
            <span class="dreamkit-menu__description">{about}</span>
          </span>
        </a>
      </li>
    {/each}
    <li>
      <a class="dreamkit-menu__service" href="/admin?all" aria-current="true">
        <span class="dreamkit-menu__service-copy">
          <strong>{t('admin.shell.brand')}</strong>
          <span class="dreamkit-menu__description">{t('admin.dreamkit.cms.about')}</span>
          <span class="dreamkit-menu__current">{t('admin.dreamkit.here')}</span>
        </span>
      </a>
    </li>
  </ul>
</nav>
