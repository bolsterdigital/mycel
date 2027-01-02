<!-- The message on an open article (ADR 050 rule 5), after the text, the same for everyone. Without
     JavaScript it stands there as an ordinary part of the page and its button leads to the page
     with the form. `static/_site/paywall.js` moves it into the text, decides from what this browser
     keeps whether it shows, and swaps the button for the form. CSS keeps it out of sight where a
     script will run, so nothing jumps. The words of the limit and of the thanks are in the page as
     data: they are not true for who has not got there.
     Rejected: a `dialog`, which takes the focus of someone who is reading. -->
<script lang="ts">
  import type { PaywallMessage } from '#lib/server/public/paywall/message.js';
  import Wall from './Wall.svelte';

  let { message }: { message: PaywallMessage } = $props();
  const signup = $derived(message.signup);
</script>

<svelte:head>
  <script type="module" src="/_site/paywall.js"></script>
</svelte:head>

<div
  class="wall-band paywall width-full"
  data-paywall={message.form}
  data-item={message.itemId}
  data-key={message.key}
  data-free={message.free}
  data-opens={message.opensWith}
  data-limit-title={message.limit?.title}
  data-limit-body={message.limit?.body}
>
  <Wall card={message} id="paywall-title" {top} action={signup ? action : undefined} />
</div>

{#snippet top()}
  {#if message.form === 'closable'}
    <button type="button" class="wall-close" hidden
      >{message.close}<svg viewBox="0 0 16 16" aria-hidden="true"
        ><path d="M3 3l10 10M13 3L3 13" /></svg
      ></button
    >
  {/if}
{/snippet}

{#snippet action()}
  {#if message.primary}
    <p class="wall-go"><a class="button" href={message.primary.href}>{message.primary.label}</a></p>
  {/if}
  {#if signup}
    <form
      hidden
      method="post"
      action={signup.action}
      data-thanks-title={signup.thanks.title}
      data-thanks-body={signup.thanks.body}
      data-page={signup.page}
      data-sending={signup.sending}
      data-failed={signup.failed}
    >
      <input type="hidden" name="formId" value={signup.formId} />
      <div class="hp" aria-hidden="true">
        <label for="paywall-website">{signup.honeypot}</label>
        <input
          id="paywall-website"
          name="website"
          type="text"
          tabindex="-1"
          autocomplete="off"
          data-1p-ignore
          data-lpignore="true"
          data-bwignore
          data-form-type="other"
        />
      </div>
      <label for="paywall-email">{signup.email.label}</label>
      <p class="error" id="paywall-email-error" data-error-for={signup.email.name} hidden></p>
      <div class="wall-row">
        <input
          id="paywall-email"
          name={signup.email.name}
          type="email"
          autocomplete="email"
          required
          maxlength="320"
          placeholder={signup.email.example}
        />
        <button type="submit" class="button">{signup.submit}</button>
      </div>
      <p class="error" id="paywall-consent-error" data-error-for={signup.consent.name} hidden></p>
      <div class="wall-consent">
        <input
          id="paywall-consent"
          name={signup.consent.name}
          type="checkbox"
          required
          aria-describedby={signup.consent.help ? 'paywall-consent-help' : undefined}
        />
        <label for="paywall-consent">{signup.consent.label}</label>
      </div>
      {#if signup.consent.help}<p id="paywall-consent-help">{signup.consent.help}</p>{/if}
      <p class="wall-status" role="status"></p>
    </form>
  {/if}
{/snippet}
