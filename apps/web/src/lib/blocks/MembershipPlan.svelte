<!-- A membership on a site that cannot take a payment now (ADR 050 rule 9): its name, what it
     costs, and that joining is not possible yet, where the form would stand. No field and no
     button to pay, so nobody learns it after filling one in; a site that chose a newsletter for its
     paywall offers that here, as a link to its own page. Rejected: the form with its fields disabled,
     which a screen reader walks through for nothing, and the price as a sentence under the form. -->
<script lang="ts">
  import { headingTag } from './headings.js';
  import type { BlockCopy, MembershipPlan } from './model.js';

  let {
    plan,
    copy,
    depth,
  }: { plan: MembershipPlan; copy: BlockCopy['membershipPlan']; depth: number } = $props();
</script>

<div class="plan">
  <div class="plan-offer">
    <p class="plan-kind">{copy.kind}</p>
    <svelte:element this={headingTag(depth)}>{plan.name}</svelte:element>
    <ul class="plan-prices">
      {#each plan.prices as { interval, amount } (interval)}
        <li><strong>{amount}</strong> <span>{copy.per[interval]}</span></li>
      {/each}
    </ul>
  </div>
  <div class="plan-note">
    <svelte:element this={headingTag(depth + 1)}>{copy.notYet}</svelte:element>
    <p>{plan.newsletter ? copy.notYetNewsletter : copy.notYetText}</p>
    {#if plan.newsletter}
      <p><a class="button" href={plan.newsletter.href}>{plan.newsletter.label}</a></p>
    {/if}
  </div>
</div>
