<!-- A colour as a small swatch with its hex code beside it. The swatch is the native
     <input type="color">, so the system picker and its keyboard handling stay; the hex code is the
     field that posts, so the form works without JavaScript and a code can be pasted. With
     JavaScript the two follow each other, `onchange` hears every valid colour and `onclear` an
     emptied code (an optional colour given back to its default). `hideLabel`
     keeps the label for screen readers only, for a cell whose row and column already name it
     (the theme's colour table). An empty or unfinished code is no colour: the native swatch must
     hold one, so it keeps black underneath but shows a crossed-out box and says "no colour" to a
     screen reader, apart from a chosen black. Rejected: a palette of our own, which would rebuild the system
     picker less accessibly; and the native input alone at full width, a wide coloured bar. -->
<script lang="ts">
  import { ui } from '../../../../i18n/index.js';
  import Field from './Field.svelte';

  const HEX = /^#[0-9a-f]{6}$/i;

  let {
    id,
    name,
    label,
    locale,
    value,
    hint,
    error,
    hideLabel = false,
    required = false,
    onchange,
    onclear,
  }: {
    id: string;
    name: string;
    label: string;
    locale: string;
    /** `#rrggbb`. */
    value: string;
    hint?: string | undefined;
    error?: string | undefined;
    hideLabel?: boolean;
    required?: boolean;
    /** Every valid colour picked or typed, for a live preview such as a contrast ratio. */
    onchange?: ((value: string) => void) | undefined;
    /** The code emptied: an optional colour no longer chosen. */
    onclear?: (() => void) | undefined;
  } = $props();

  const t = $derived(ui(locale));
  // svelte-ignore state_referenced_locally
  let current = $state(value);
  const pick = (next: string) => {
    if (!HEX.test(next)) return;
    current = next;
    onchange?.(next);
  };
  /** The code as typed: an empty or partial one shows the empty swatch until it is a colour. */
  const type = (next: string) => {
    current = next;
    if (next.trim() === '') onclear?.();
    pick(next);
  };
  const empty = $derived(!HEX.test(current));
</script>

<div class={['ui-color', hideLabel && 'hide-label']}>
  <Field {id} {label} {locale} {hint} {error} {required} size="s">
    {#snippet control(attributes)}
      <div class="ui-color-pair">
        <input
          type="color"
          id="{id}-swatch"
          class={['ui-color-swatch', empty && 'is-empty']}
          value={empty ? '#000000' : current.toLowerCase()}
          aria-label="{label}: {t('admin.ui.color.picker')}{empty
            ? `, ${t('admin.ui.color.none')}`
            : ''}"
          oninput={(event) => pick(event.currentTarget.value)}
        />
        <input
          type="text"
          {name}
          {...attributes}
          value={current}
          pattern="#[0-9A-Fa-f]{'{6}'}"
          maxlength={7}
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          oninput={(event) => type(event.currentTarget.value)}
        />
      </div>
    {/snippet}
  </Field>
</div>
