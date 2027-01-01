<!-- One group of the admin's main navigation: an optional short label and a list of links, each
     with its icon. The label names the list (aria-labelledby) instead of being a heading, so the
     sidebar adds no headings before the page's own h1. The current item carries
     aria-current="page"; a group without items renders nothing, so a member who may see none of
     its screens sees no empty label. An item may bring the screens under it, in groups with a
     label of their own or as one plain list: a native disclosure with an explicit overview link, of
     which one at a time is open. In the menu beside a wide screen it is a panel over the page
     (theme/admin.css), so the entries keep their place; elsewhere it opens in place. It starts
     closed, since the panel would lie over the screen you came for; the filled entry says where you
     are, and on a phone nav.js opens it with the menu. Rejected: a parent link that pretends to
     toggle what is under it, and opening on hover, which a pointer on its way elsewhere sets off.
     An item may say that something there asks for attention: a red dot, and the same words
     after its label in the accessible name, so the dot only repeats what is said. -->
<script lang="ts">
  import Icon from '../Icon.svelte';
  import type { IconName } from '../icons.js';

  type Screens = {
    label?: string | undefined;
    links: readonly { label: string; href: string; current?: boolean }[];
  };

  let {
    id,
    label,
    items,
  }: {
    id: string;
    label?: string | undefined;
    items: readonly {
      href: string;
      label: string;
      icon: IconName;
      current?: boolean;
      groups?: readonly Screens[] | undefined;
      /** Words for what asks for attention there ("needs attention"); no dot without them. */
      attention?: string | undefined;
    }[];
  } = $props();

  const named = (item: (typeof items)[number]) =>
    item.attention ? `${item.label}, ${item.attention}` : undefined;
  const mark = (item: (typeof items)[number]) =>
    !item.current
      ? undefined
      : item.groups?.some(({ links }) => links.some((link) => link.current))
        ? 'true'
        : 'page';
</script>

{#if items.length}
  <div class="ui-navgroup">
    {#if label}<p class="ui-navgroup-label" id="{id}-label">{label}</p>{/if}
    <ul aria-labelledby={label ? `${id}-label` : undefined}>
      {#each items as item, at (item.href)}
        <li>
          {#if item.groups?.length}
            <details class="ui-navgroup-disclosure" name={id} data-over-page>
              <summary aria-current={item.current ? 'true' : undefined} aria-label={named(item)}
                ><Icon name={item.icon} /><span>{item.label}</span>{#if item.attention}<small
                    class="ui-attention-dot"
                  ></small>{/if}<Icon name="chevron-down" /></summary
              >
              <div class="ui-navgroup-sub">
                <a href={item.href} aria-current={mark(item)}>{item.label}</a>
                <div class="ui-navgroup-screens">
                  {#each item.groups as group, n (n)}
                    <div>
                      {#if group.label}
                        <p class="ui-navgroup-label" id="{id}-{at}-{n}">{group.label}</p>
                      {/if}
                      <ul aria-labelledby={group.label ? `${id}-${at}-${n}` : undefined}>
                        {#each group.links as link (link.href)}
                          <li>
                            <a href={link.href} aria-current={link.current ? 'page' : undefined}
                              >{link.label}</a
                            >
                          </li>
                        {/each}
                      </ul>
                    </div>
                  {/each}
                </div>
              </div>
            </details>
          {:else}
            <a href={item.href} aria-current={mark(item)} aria-label={named(item)}
              ><Icon name={item.icon} /><span>{item.label}</span>{#if item.attention}<small
                  class="ui-attention-dot"
                ></small>{/if}</a
            >
          {/if}
        </li>
      {/each}
    </ul>
  </div>
{/if}
