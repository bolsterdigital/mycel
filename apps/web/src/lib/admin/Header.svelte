<!-- Who is logged in, and the way out. A native form post: logout works without JavaScript. -->
<script lang="ts">
  import { Button, OperatorAvatar } from './ui/index.js';
  import { fill, ui } from '../../i18n/index.js';

  let {
    locale,
    email,
    name,
    hasPicture,
  }: { locale: string; email: string; name: string | null; hasPicture: boolean } = $props();
  const t = $derived(ui(locale));
</script>

<header class="admin-header">
  <p>
    <OperatorAvatar {email} {name} {hasPicture} /><span
      >{fill(t('admin.signedInAs'), { email })}</span
    >
  </p>
  <form method="post" action="/admin/logout">
    <Button variant="secondary">{t('admin.logout')}</Button>
  </form>
</header>
