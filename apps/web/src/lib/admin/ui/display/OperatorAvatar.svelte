<!-- A background loads without JavaScript and paints nothing on error. The account text
     beside this decorative image names the control. -->
<script lang="ts">
  let {
    name,
    email,
    hasPicture = false,
  }: { name: string | null; email: string; hasPicture?: boolean } = $props();

  const initials = $derived.by(() => {
    const words = (name ?? '').match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? [];
    const letters = (text: string) => text.match(/[\p{L}\p{N}]\p{M}*/gu) ?? [];
    const display =
      words.length > 1
        ? [letters(words[0]!)[0], letters(words.at(-1)!)[0]].join('')
        : letters(words[0] ?? email.split('@')[0] ?? '')
            .slice(0, 2)
            .join('');
    return (display || '?').toUpperCase();
  });
</script>

<span class="operator-avatar" class:has-picture={hasPicture} aria-hidden="true">
  <bdi>{initials}</bdi>
</span>

<style>
  .operator-avatar {
    display: inline-grid;
    place-items: center;
    position: relative;
    flex: none;
    inline-size: 1.75rem;
    block-size: 1.75rem;
    overflow: hidden;
    border-radius: 50%;
    background: var(--color-muted-bg);
    color: var(--color-body-fg);
    font-size: 0.625rem;
    font-weight: 700;
    line-height: 1;
  }
  .has-picture::after {
    content: '';
    position: absolute;
    inset: 0;
    background: url('/admin/voorkeuren/picture') center / cover no-repeat;
  }
</style>
