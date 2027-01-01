<!-- A form block (`form` and the legacy `signup-form`): a native form that posts to the page's
     own action and works without JavaScript (ADR 009). Moved from the probe's page unchanged:
     labels tied to inputs, errors linked with aria-describedby, an error summary on top after a
     failed post, the honeypot out of sight (and out of reach of the password managers that fill
     a `website` field anyway: the four `data-*ignore` attributes), the signed `_started` token
     and the proof-of-work challenge for `static/_form/proof.js`, which adds nothing visible.
     `card` is a wrapper class. Labels stand above their fields wherever a form is a block; only a
     campaign's action area asks for `labels="compact"` (MY-341), where a short label of a text field
     may stand inside it once `static/_form/compact-labels.js` has measured that it fits. Where a
     form renders decides that, not `variant` and nothing stored. No ARIA where native semantics
     suffice. In the admin preview (#11) `preview` is the note to show, or '' for none, the fields sit
     in a disabled fieldset and the proof script is not loaded: a preview never posts. The grid of
     `.signup` places its own children only, so that fieldset is a `.signup` as well (preview.css
     takes its frame away): the space between the fields and the half fields are those of the site.
     Rejected: `display: contents` on it, under which the fields shift.
     A block with a title or a text of its own is one part: they stand beside the form where
     the block is wide and above it where it is not, and there the fields fill their column. The
     button follows the last field in the source, on its line where that is a box to tick. Rejected:
     the button beside the address, which would take Tab past the consent and back. -->
<script lang="ts">
  import { headingTag } from './headings.js';
  import MembershipPlan from './MembershipPlan.svelte';
  import type { FormState, RenderForm, RenderModel } from './model.js';

  let {
    form: def,
    variant,
    width,
    model,
    state,
    preview = null,
    anchor,
    labels = 'above',
    intro,
    title,
    body: text,
    depth = 1,
  }: {
    form: RenderForm;
    variant: 'default' | 'card';
    width: 'content' | 'wide' | 'full';
    model: Pick<RenderModel, 'locale' | 'copy'>;
    state: FormState | null | undefined;
    preview?: string | null;
    /** The element id a link to this block lands on (`anchor.ts`). */
    anchor?: string;
    /** Where the labels of text fields stand; `compact` is the campaign action area's alone. */
    labels?: 'above' | 'compact';
    /** What the visitor signs up for, in the block so a link to it shows both. */
    intro?: string | undefined;
    /** The block's own title and text. */
    title?: string | undefined;
    body?: string | undefined;
    /** The heading depth the block sits under; its title is one deeper. */
    depth?: number;
  } = $props();

  // A label inside a field suits a line of text someone types. A date shows its own pattern, a
  // number field is too narrow, and choices and amounts keep their label or legend.
  const COMPACT_TYPES: readonly string[] = ['text', 'email', 'phone', 'url', 'textarea'];
  // Render-blocking, so labels do not move after the first paint; a fixed string because Svelte's
  // types do not know `blocking` (the public layout's `TRANSITIONS_TAG`).
  const COMPACT_LABELS_TAG =
    '<script type="module" src="/_form/compact-labels.js" blocking="render"></' + 'script>';

  const previewing = $derived(preview !== null);
  const mine = $derived(state?.formId === def.formId ? state : null);
  const hasProblem = $derived(!!mine && (mine.errors.length > 0 || !!mine.message));
  // What the refused post brought back, also for another form on the page: it is one visit.
  const arrival = $derived(state?.arrival ?? def.arrival);
  const textValue = (name: string) => {
    const value = mine?.values?.[name];
    return typeof value === 'string' ? value : '';
  };
  const errorFor = (field: string) => mine?.errors.find((e) => e.field === field)?.message;
</script>

<svelte:head>
  {#if labels === 'compact'}{@html COMPACT_LABELS_TAG}{/if}
  <!-- Solves the proof-of-work challenge in `data-proof` into `_proof`; one module per page,
       however many forms. Without it the form still posts, on the stricter route. -->
  {#if !previewing}<script type="module" src="/_form/proof.js"></script>
    {#if def.conditionalHelp}<script type="module" src="/_form/conditions.js"></script>{/if}{/if}
</svelte:head>

<div id={anchor} class="block form form-{variant} width-{width}">
  {#if title || text}
    <div class="form-split">
      <div class="form-words">
        {#if title}<svelte:element this={headingTag(depth + 1)}>{title}</svelte:element>{/if}
        {#if text}<p>{text}</p>{/if}
      </div>
      <div class="form-side">{@render content()}</div>
    </div>
  {:else}
    {@render content()}
  {/if}
</div>

{#snippet content()}
  {#if def.membership === null}
    <!-- A membership form whose tier sells nothing now takes no member: no form to fill in. -->
    <p>{model.copy.membershipUnavailable}</p>
  {:else if def.membership?.plan}
    <!-- And while the site cannot take a payment, what it costs and nothing to fill in. -->
    <MembershipPlan
      plan={def.membership.plan}
      copy={model.copy.membershipPlan}
      depth={title ? depth + 2 : depth + 1}
    />
  {:else}
    {#if intro}<p class="form-intro">{intro}</p>{/if}
    <form
      method="post"
      class="signup"
      data-proof={previewing ? undefined : JSON.stringify(def.proof)}
      data-conditions={!previewing && def.conditionalHelp ? JSON.stringify(def.fields) : undefined}
    >
      {#if previewing}
        {#if preview}<p class="muted">{preview}</p>{/if}
        <fieldset disabled class="signup preview">{@render body()}</fieldset>
      {:else}
        {@render body()}
      {/if}
    </form>
  {/if}
{/snippet}

{#snippet body()}
  {#if mine && hasProblem}
    <div class="error-summary" role="alert" aria-labelledby="summary-{def.formId}">
      <h2 id="summary-{def.formId}">{model.copy.summaryTitle}</h2>
      {#if mine.message}<p>{mine.message}</p>{/if}
      {#if mine.errors.length}
        <ul>
          {#each mine.errors as e (e.field)}
            {@const custom = def.fields.find((field) => field.name === e.field)?.customAmount}
            <li>
              <a
                href="#f-{def.formId}-{e.field}{custom && textValue(e.field) === custom.choice
                  ? '-custom'
                  : ''}">{e.message}</a
              >
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}

  {#if def.conditionalHelp}<p>{def.conditionalHelp}</p>{/if}
  {#if def.version}<input type="hidden" name="_formVersion" value={def.version} />{/if}
  <input type="hidden" name="formId" value={def.formId} />
  <input type="hidden" name="locale" value={model.locale} />
  <input type="hidden" name="_started" value={def.startedToken} />
  <input type="hidden" name="_proof" value="" />
  {#if arrival && !previewing}<input type="hidden" name="_arrival" value={arrival} />{/if}
  <div class="hp" aria-hidden="true">
    <label for="f-{def.formId}-website">{model.copy.honeypotLabel}</label>
    <input
      id="f-{def.formId}-website"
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

  {#if def.membership}
    <!-- What a membership costs (MY-254 PR 4): one radio button per interval the tier sells,
         posted as `membership-interval`; the first is checked, so the price is never typed. -->
    {@const chosen = textValue('membership-interval') || def.membership.options[0]?.value}
    <fieldset class="field amount interval">
      <legend>{def.membership.legend}</legend>
      <div class="presets">
        {#each def.membership.options as option, i (option.value)}
          <label class="preset"
            ><input
              id="f-{def.formId}-membership{i ? `-${i}` : ''}"
              type="radio"
              name="membership-interval"
              value={option.value}
              checked={chosen === option.value}
            />{option.label}</label
          >
        {/each}
      </div>
    </fieldset>
  {/if}

  {#each def.fields as field (field.name)}
    {@const id = `f-${def.formId}-${field.name}`}
    {@const error = errorFor(field.name)}
    {@const describedBy =
      [error ? `${id}-error` : '', field.help ? `${id}-help` : ''].filter(Boolean).join(' ') ||
      undefined}
    {#if field.intervals}
      <!-- How often (MY-254): radio buttons above the amounts, posted as `<name>-interval`; the
           first offered is checked, so a visitor who skips it gives as the form proposes. -->
      {@const chosen = textValue(`${field.name}-interval`) || field.intervals.options[0]?.value}
      <fieldset class="field amount interval">
        <legend>{field.intervals.legend}</legend>
        <div class="presets">
          {#each field.intervals.options as option, i (option.value)}
            <label class="preset"
              ><input
                id="{id}-interval{i ? `-${i}` : ''}"
                type="radio"
                name="{field.name}-interval"
                value={option.value}
                checked={chosen === option.value}
              />{option.label}</label
            >
          {/each}
        </div>
      </fieldset>
    {/if}
    {#if field.type === 'hidden'}
      <input type="hidden" name={field.name} value={field.value ?? ''} />
    {:else if field.type === 'amount' && field.presets}
      {@const choices = field.customAmount
        ? [...field.presets, { value: field.customAmount.choice, label: field.customAmount.option }]
        : field.presets}
      <!-- One native radio group chooses which amount the server reads, even without script. -->
      <fieldset class="field amount amount-picker" data-form-field aria-describedby={describedBy}>
        <legend>{field.label}</legend>
        {#if field.help}<p id="{id}-help">{field.help}</p>{/if}
        {#if error}<p class="error" id="{id}-error">{error}</p>{/if}
        <div class="amount-choices" class:amount-quad={choices.length === 4}>
          {#each choices.filter((_, i) => i % 2 === 0) as first, pair (first.value)}
            <div class="amount-pair">
              {#each choices.slice(pair * 2, pair * 2 + 2) as preset, i (preset.value)}
                <label
                  class="amount-choice"
                  class:custom-choice={preset.value === field.customAmount?.choice}
                >
                  <input
                    id={pair === 0 && i === 0 ? id : `${id}-${pair * 2 + i}`}
                    type="radio"
                    name={field.name}
                    value={preset.value}
                    required={field.required}
                    checked={textValue(field.name) === preset.value}
                  />{preset.label}
                </label>
              {/each}
            </div>
          {/each}
        </div>
        {#if field.customAmount}
          <div class="amount-custom">
            <label for="{id}-custom">{field.customAmount.label}</label>
            <input
              id="{id}-custom"
              name={field.customAmount.name}
              type="text"
              inputmode="decimal"
              autocomplete="off"
              aria-invalid={error ? 'true' : undefined}
              aria-describedby={describedBy}
              value={textValue(field.customAmount.name)}
            />
          </div>
        {/if}
      </fieldset>
    {:else if field.type === 'multiple-choice'}
      {@const posted = mine?.values?.[field.name]}
      <!-- A box per choice: a `select multiple` keeps only the last plain click. No native
           `required`, which would ask for every box; the server asks for at least one. -->
      <fieldset class="field choices" data-form-field aria-describedby={describedBy}>
        <legend>{field.label}</legend>
        {#if field.help}<p id="{id}-help">{field.help}</p>{/if}
        {#if error}<p class="error" id="{id}-error">{error}</p>{/if}
        {#each field.options ?? [] as option, i (option.value)}
          <label
            ><input
              id={i ? `${id}-${i}` : id}
              type="checkbox"
              name={field.name}
              value={option.value}
              aria-invalid={error ? 'true' : undefined}
              checked={Array.isArray(posted)
                ? posted.includes(option.value)
                : posted === option.value}
            /><span>{option.label}</span></label
          >
        {/each}
      </fieldset>
    {:else if field.type === 'consent' || field.type === 'name-consent' || field.type === 'checkbox'}
      <div class="field check" data-form-field>
        {#if error}<p class="error" id="{id}-error">{error}</p>{/if}
        <input
          {id}
          name={field.name}
          type="checkbox"
          required={field.required}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={describedBy}
          checked={['on', 'true', '1'].includes(textValue(field.name))}
        />
        <label for={id}>{field.label}</label>
        {#if field.help}<p id="{id}-help">{field.help}</p>{/if}
      </div>
    {:else}
      <div
        class="field"
        class:field-compact={!!field.layout}
        class:field-half={field.layout === 'half'}
        data-form-field
        data-compact-label={labels === 'compact' && COMPACT_TYPES.includes(field.type)
          ? ''
          : undefined}
      >
        <label for={id}>{field.label}</label>
        {#if field.help}<p id="{id}-help">{field.help}</p>{/if}
        {#if error}<p class="error" id="{id}-error">{error}</p>{/if}
        {#if field.type === 'textarea'}
          <textarea
            autocomplete="off"
            {id}
            name={field.name}
            required={field.required}
            maxlength={field.maxLength ?? 10000}
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={describedBy}>{textValue(field.name)}</textarea
          >
        {:else if field.type === 'choice'}
          <select
            autocomplete="off"
            {id}
            name={field.name}
            required={field.required}
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={describedBy}
          >
            <option value=""></option>
            {#each field.options ?? [] as option (option.value)}
              <option value={option.value} selected={textValue(field.name) === option.value}
                >{option.label}</option
              >
            {/each}
          </select>
        {:else}
          <input
            {id}
            name={field.name}
            type={field.type === 'email'
              ? 'email'
              : field.type === 'phone'
                ? 'tel'
                : field.type === 'url'
                  ? 'url'
                  : field.type === 'date'
                    ? 'date'
                    : field.type === 'number' || field.type === 'amount'
                      ? 'number'
                      : 'text'}
            inputmode={field.type === 'url' ? 'url' : undefined}
            autocomplete={field.type === 'email'
              ? 'email'
              : field.type === 'phone'
                ? 'tel'
                : field.type === 'url'
                  ? 'url'
                  : field.name === 'name'
                    ? 'name'
                    : 'off'}
            required={field.required}
            min={field.min}
            max={field.max}
            step={field.type === 'amount' ? '0.01' : field.type === 'number' ? 'any' : undefined}
            maxlength={field.maxLength ?? (field.type === 'text' ? 4000 : undefined)}
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={describedBy}
            value={textValue(field.name)}
          />
        {/if}
      </div>
    {/if}
  {/each}

  <button type="submit" class="button">{def.submitLabel}</button>
{/snippet}
