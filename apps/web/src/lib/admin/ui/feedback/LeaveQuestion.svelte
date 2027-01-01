<!-- "Leave without saving?", for a browser that never asks it: an iPad or iPhone. The shell has it
     once; static/_admin/leave.js, which comes along with whatever holds input, opens it before a link
     or a form takes that away. Every other browser asks in its own words, and without JavaScript
     nothing knows that someone typed.
     Staying comes first and has the focus, so Enter and Escape both keep the text. The answers submit
     a form of the dialog, which closes it on every iPad that has dialogs; `command` came later.
     Rejected: the words in the script (copy lives in the catalogs) and a question per screen. -->
<script lang="ts">
  import { ui } from '../../../../i18n/index.js';
  import Button from '../display/Button.svelte';
  import Dialog from './Dialog.svelte';

  let { locale }: { locale: string } = $props();
  const t = $derived(ui(locale));
</script>

<Dialog id="leave-question" title={t('admin.shell.leave')} {locale} question>
  <form id="leave-answer" method="dialog"><p>{t('admin.shell.leave.lost')}</p></form>
  {#snippet foot()}
    <Button form="leave-answer" value="stay" autofocus>{t('admin.shell.leave.stay')}</Button>
    <Button form="leave-answer" value="leave" variant="secondary"
      >{t('admin.shell.leave.go')}</Button
    >
  {/snippet}
</Dialog>
