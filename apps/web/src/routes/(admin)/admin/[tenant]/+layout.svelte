<!-- One tenant shell keeps site context and navigation across server-rendered admin routes.
     Native links and details keep the entire route map available without JavaScript.
     The bar over every screen (lib/admin/ui/bar, admin-patterns.md § Bar) holds what is the same
     everywhere: the site, the language of its content, the way to the site, the notifications and
     the account. The shell says what it shows and draws it, except on an edit screen: that says so
     with `itemView` in its page data and draws the bar itself, around its own actions.
     The navigation (#66 PR 1, brief edit-screen § 4): the dashboard first, then three groups with
     short labels and Lucide icons, Content, Library and Manage; a member sees only the items their
     capabilities open. On a phone it folds into one row with the site's name and ☰ Menu, closed by
     default; from 60rem admin.css shows the list whatever `open` says. Rejected: a heading "Menu"
     over the list, and a JavaScript drawer (the details element already opens, closes and is
     announced).
     From 60rem a button in the bar collapses the list to a rail of icons (#87);
     static/_admin/nav.js shows it and remembers the choice per browser, so without JavaScript there
     is no button and the list stays whole. Manage and Settings, and the screens under them, come
     from one data file (src/lib/admin/nav.ts, #114): the shell shows a screen's place before it is
     opened, and a screen knows nothing of the shell. From 60rem those screens stand in a panel
     beside the menu; the two boxes around the menu are what the panel hangs on and what scrolls
     (admin.css). Over the list stands the name of the product or, on an installation of Dreamkit
     itself, the menu of its services (lib/admin/ui/dreamkit).
     Manage gets a dot while something only an administrator can solve asks for attention. It and the
     bell's count come from the one `attention.list` of the layout load (brief § 5).
     `data-sveltekit-reload`: every link in the shell is a real navigation, also on the two hydrated
     screens. The admin's scripts run once per document and the leave warning is `beforeunload`, so
     a router carrying a click off the editor left a screen that no longer noticed changes (#145).
     Rejected: re-initialising each script per mount, which would need every script to undo its
     document listeners, for a transition this admin does not want.
     An iPad or iPhone never gives that warning, so there the shell does (LeaveQuestion).
     Under `nieuwsbrief/` the same shell shows the newsletter's own menu instead of the site's
     (ADR 042 rule 4): Editions, Lists, Subscribers and, last, a way back to the site
     admin; the site's menu has a Newsletter entry beside the dashboard. One shell keeps the session
     and the bar the same in both. Rejected: a second layout for the newsletter, whose bar would
     drift apart from this one.
     `#new-tab` is what a link that opens one says to a screen reader; hidden, because only those
     links should say it.
     `data-image-limit` and `data-image-refusal` hold the photo limit for every upload script
     (static/_admin/shrink-image.js): one place for the number and the words, whichever
     screen uploads. -->
<script lang="ts">
  import AdminScript from '#lib/admin/trusted/AdminScript.svelte';
  import { page } from '$app/state';
  import {
    ClosedSite,
    IconSprite,
    LeaveQuestion,
    MenuEnd,
    MenuHead,
    MenuTop,
    NavGroup,
    ScreenMenu,
    TopBar,
    setShell,
    type IconName,
  } from '#lib/admin/ui/index.js';
  import { inNewsletter, navEntries, newsletterEntries, type NavEntry } from '#lib/admin/nav.js';
  import { MANAGE_SOURCES } from '#lib/admin/attention/words.js';
  import '#lib/admin/attention/attention.css';
  import '#lib/admin/ui/bar/bar.css';
  import { MAX_STORED_EDGE } from '@mycel/core';
  import { fill, plural, ui } from '../../../../i18n/index.js';
  import type { LayoutProps } from './$types';

  let { data, children }: LayoutProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const path = $derived(page.url.pathname);
  const within = (segment: string) =>
    path === `${base}/${segment}` || path.startsWith(`${base}/${segment}/`);
  /** Pages and articles are separate menu items (editor trial 2026-10-28): every content route
   * says which type it shows as `contentType` in its page data, the editor and writer included. */
  /** The editor of a campaign's landing page sits under Campaigns, not Pages. */
  const campaignPage = $derived(!!(page.data as { campaign?: unknown }).campaign);
  const contentType = $derived(
    (page.data as { contentType?: unknown }).contentType === 'article' ? 'article' : 'page'
  );
  /** An event is a page under Events, a zone one under Zones: `contentProfile` in the page data. */
  const profile = $derived((page.data as { contentProfile?: unknown }).contentProfile ?? null);
  /** Set by an edit screen: where its item opens on the site, null while it is not live. */
  const itemView = $derived((page.data as { itemView?: string | null }).itemView);
  const editing = $derived(itemView !== undefined);
  /** Set by a screen that was asked for in another language than the admin's own (`?locale=`). */
  const editLocale = $derived((page.data as { editLocale?: string | null }).editLocale);
  const has = (capability: (typeof data.capabilities)[number]) =>
    data.capabilities.includes(capability) || data.capabilities.includes('tenant:admin');

  const attention = $derived(typeof data.attention === 'object' ? data.attention : null);
  const unread = $derived(attention?.summary.unread ?? 0);
  const manageAsks = $derived(
    attention?.items.some((i) => MANAGE_SOURCES.includes(i.source)) ?? false
  );

  setShell(() => ({
    locale: data.locale,
    base,
    path,
    siteName: data.tenant.name,
    siteLocale: data.tenant.defaultLocale,
    closed: data.closed,
    view: itemView
      ? { href: itemView, item: true }
      : data.viewSite
        ? { href: data.viewSite, item: false }
        : null,
    content:
      data.tenant.locales.length > 1 && !editing
        ? {
            current: editLocale ?? data.contentLocale,
            locales: data.tenant.locales,
            back: path + page.url.search,
          }
        : null,
    account: data.account,
    unread: data.attention === null ? null : unread,
    dreamkit: data.dreamkitMenu,
  }));

  type Item = {
    href: string;
    label: string;
    icon: IconName;
    current: boolean;
    groups?: NavEntry['groups'];
  };
  const newsletter = $derived(inNewsletter(base, path));
  const home = $derived<Item[]>([
    {
      href: base,
      label: t('admin.nav.dashboard'),
      icon: 'layout-dashboard',
      current: path === base,
    },
    ...(has('content:read')
      ? [
          {
            href: `${base}/nieuwsbrief/edities`,
            label: t('admin.newsletter.title'),
            icon: 'mail' as const,
            current: false,
          },
        ]
      : []),
  ]);
  const newsletterGroups = $derived([
    {
      id: 'nav-newsletter',
      label: t('admin.newsletter.title'),
      items: newsletterEntries({ base, pathname: path, capabilities: data.capabilities, t }),
    },
    {
      id: 'nav-site-admin',
      label: undefined,
      items: [
        {
          href: base,
          label: t('admin.newsletter.nav.site'),
          icon: 'arrow-left-right' as const,
          current: false,
        },
      ],
    },
  ]);
  const groups = $derived.by(() => {
    const content: Item[] = has('content:read')
      ? (['page', 'article'] as const).map((type) => ({
          href: `${base}/content?type=${type}`,
          label: t(type === 'page' ? 'admin.content.filter.page' : 'admin.content.filter.article'),
          icon: type === 'page' ? 'panels-top-left' : 'square-pen',
          current: within('content') && contentType === type && !campaignPage && !profile,
        }))
      : [];
    if (has('content:read'))
      content.push(
        ...(
          [
            ['event', 'calendar'],
            ['vacancy', 'briefcase-business'],
            ['dossier', 'folders'],
            ['zone', 'panel-bottom'],
          ] as const
        ).map(([name, icon]) => ({
          href: `${base}/content?type=page&profile=${name}`,
          label: t(`admin.content.filter.${name}`),
          icon,
          current: within('content') && profile === name,
        }))
      );
    // Campaigns are content under Content (navigation choice 2026-10-31), after the two
    // stored types they are built from. The announcement bar is a tab there (campaigns/tabs.ts).
    if (has('content:read'))
      content.push({
        href: `${base}/campaigns`,
        label: t('admin.campaign.title'),
        icon: 'megaphone',
        current: within('campaigns') || within('announcements') || campaignPage,
      });
    if (has('content:read'))
      content.push({
        href: `${base}/sections`,
        label: t('admin.sections.title'),
        icon: 'list',
        current: within('sections'),
      });
    if (has('content:read'))
      content.push({
        href: `${base}/podcasts`,
        label: t('admin.podcasts.title'),
        icon: 'mic',
        current: within('podcasts'),
      });
    if (has('content:read'))
      content.push({
        href: `${base}/people`,
        label: t('admin.people.title'),
        icon: 'users',
        current: within('people'),
      });
    const library: Item[] = has('media:read')
      ? [
          {
            href: `${base}/media`,
            label: t('admin.nav.media'),
            icon: 'image',
            current: within('media'),
          },
        ]
      : [];
    // The site's saved patterns (ADR 012 rule 8), next to the media they reuse.
    if (has('content:read'))
      library.push({
        href: `${base}/patterns`,
        label: t('admin.nav.patterns'),
        icon: 'layers',
        current: within('patterns'),
      });
    const site = navEntries({
      base,
      pathname: path,
      search: page.url.search,
      capabilities: data.capabilities,
      t,
    }).map((entry) => ({
      ...entry,
      attention: entry.id === 'manage' && manageAsks ? t('admin.attention.manage') : undefined,
    }));
    return [
      { id: 'nav-content', label: t('admin.nav.group.content'), items: content },
      { id: 'nav-library', label: t('admin.nav.group.library'), items: library },
      { id: 'nav-site', label: undefined, items: site },
    ];
  });
  /** The longest label of the site's menu: the column keeps its width on every screen. */
  const longest = $derived(
    [...home, ...groups.flatMap(({ items }) => items)]
      .map(({ label }) => label)
      .reduce((a, b) => (b.length > a.length ? b : a))
  );
</script>

<svelte:head>
  <AdminScript src="/_admin/nav.js" classic />
</svelte:head>

<IconSprite />
<a class="admin-skip" href="#admin-main">{t('admin.shell.skip')}</a>
<div
  class="admin-shell"
  data-sveltekit-reload
  data-image-limit={MAX_STORED_EDGE}
  data-image-refusal={fill(t('admin.media.error.browserScale'), { max: MAX_STORED_EDGE })}
>
  <aside class="admin-sidebar" aria-label={t('admin.shell.navigation')} data-longest={longest}>
    <div class="admin-sidebar-frame">
      <div class="admin-sidebar-scroll">
        <MenuHead />
        <a class="admin-site-name" href={base} lang={data.tenant.defaultLocale}
          ><span>{data.tenant.name}</span></a
        >
        <ScreenMenu
          label={t('admin.shell.menu')}
          navigation={t('admin.shell.navigation')}
          attention={unread ? plural(t, 'admin.attention.bell', unread) : undefined}
        >
          {#snippet top()}<MenuTop />{/snippet}
          {#snippet end()}<MenuEnd />{/snippet}
          {#if newsletter}
            {#each newsletterGroups as group (group.id)}
              <NavGroup id={group.id} label={group.label} items={group.items} />
            {/each}
          {:else}
            <NavGroup id="nav-home" items={home} />
            {#each groups as group (group.id)}
              <NavGroup id={group.id} label={group.label} items={group.items} />
            {/each}
          {/if}
        </ScreenMenu>
      </div>
    </div>
  </aside>
  <div class="admin-workspace">
    {#if editing}
      {@render children()}
    {:else}
      <TopBar />
      <div id="admin-main" tabindex="-1">
        <ClosedSite />
        {@render children()}
      </div>
    {/if}
  </div>
</div>
<p id="new-tab" hidden>{t('admin.content.edit.newTab')}</p>
<LeaveQuestion locale={data.locale} />
