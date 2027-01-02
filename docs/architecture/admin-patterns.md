# Admin patterns

How a recurring part of the admin looks and which component draws it. A screen is built from these patterns, so the admin is improved once and not screen by screen. The decision behind it is in ADR 009 (native HTML first, one accessibility gate); the measurable quality contract is [frontend-quality.md](frontend-quality.md).

Values live in one place, the tokens of [`admin.css`](../../apps/web/src/lib/theme/admin.css) on top of [`base.css`](../../apps/web/src/lib/theme/base.css). This page names tokens and never repeats a colour. Components live in [`lib/admin/ui`](../../apps/web/src/lib/admin/ui/index.ts), and every one of them is drawn in the catalogue at `/admin/<site>/_ui`, which exists outside production.

Rejected: describing patterns per screen (each screen then has its own version to polish), and a separate design file as the source (it drifts the first time a token changes).

## How to use this page

- A new or changed screen uses only the patterns below. One that is missing is designed and chosen first, then built as a component with a catalogue entry, and only then used in a screen.
- **Standard** says what holds. **In the code** says how far the shared component and the screens are, as measured on 2026-12-26. A deviation listed there is known work, not an example to copy.
- The change that removes a deviation also removes it from this page.

## Character

A worksheet, not a reading medium. A calm warm-grey ground, white fields with a hairline, one green for the primary action, status in paired colours. Dense and precise, nothing decorative. What needs attention says so in words first and in a status colour second.

- **Ground and fields.** The page is `--color-body-bg`; content stands in white fields (`--color-surface-bg`) with a `--border-width` line in `--color-border`. Borders do the work. `--shadow-1` belongs to a `Card`, `--shadow-2` to dialogs and popovers.
- **One outline deep.** An outlined group inside an outlined group becomes a subheading, a table row or a tab.
- **Two corners.** `--radius` for controls and for whatever holds rows or one line; `--radius-lg` for a card or section with content of its own.
- **Status is a pair**: `--status-*-fg` on `--status-*-bg`, 7:1 or more in both themes. Unknown never looks like healthy.
- **Controls** have a `--control-border-width` border in `--color-control-border` and are at least `--tap` high, also at 200% text. One exception: under a mouse (`pointer: fine`) a row of the main menu is 2.25rem high, because fifteen rows of `--tap` are taller than a laptop screen; for a finger it keeps `--tap`. Focus is always visible in `--color-focus`. After an action that reloads the screen, the page stands where the work was and the control with the focus is in sight, not under a bar.
- **Dark** follows the system setting of the operator. There is no toggle.

**Type.** The system font. `--step-0` for running text, `--step-2` for the one `h1`, `--step-1` for a section heading, `--step--1` for column headings, badges, breadcrumb and counts, never for a sentence someone has to read. `--font-mono` for keys, slugs and hostnames.

**Space.** One rhythm: heading, a fixed gap, content. The component owns the gap; a screen adds no margin of its own. Lists and overviews use the whole workspace; a form or an edit screen keeps one column of `--read-width`. A field is as wide as what it holds (`size` on `Field`).

**Links.** A link in running text is underlined. A row, tile or menu item that is recognisably navigation is not: its place, its shape and a visible sign such as a chevron say so at rest. Colour or hover alone is not enough. The title of a table row is such navigation: bold, first among the facts of its row and as wide as its cell, it has no line at rest, one under the pointer and the focus outline under the keyboard. The same holds for a column heading that sorts, a breadcrumb, the way back from an item, and a `link` button beside the title, in a row, in the heading of a table or in a group of buttons. A `link` button that stands alone in the content keeps its line.

**Words.** Every label comes from the i18n catalogues in every admin locale. Verbs for what the system does, status in words, dates as [Moment](#moment) says. Never a revision id, a UTC time or a raw operation name. Help that is noise after one reading waits behind an ⓘ.

**Icons** come from [`icons.ts`](../../apps/web/src/lib/admin/ui/icons.ts) and support a label; they do not replace it. Two places have icons without a word beside them, because they are the same on every screen: the collapsed menu, and in the [bar](#bar) the bell, the account and the button that collapses the menu. There the word is the accessible name and stands beside or under the icon while the pointer or the focus is on it; Escape takes it away. On a phone they have their words.

## Page order

A list screen starts with its work. From top to bottom: one line with the title and its action, one row of filters, the list. Nothing else stands above the first row, except an [action line](#action-line) for as long as its work waits.

- **Component**: `OverviewPage`, with `PageHeader` and the filter bar inside it. A screen fills the snippets and keeps the order.
- **Tokens**: 0.75rem between header, filters and list.
- **Budget**: at 1280 × 900 the first row starts within about 200 px of the top of the content. Header line, filter row, column headings and the two gaps between them take about 180 px, so there is no room for a second line anywhere.
- The count and the choice of columns share the line of the column headings: `count` and `tools` on `Table` put them at the end of the first heading. Active filters are chips under the filter row and take a line only when there are any.
- A row that can be selected has its box in a first column of its own ([`RowSelect`](../../apps/web/src/lib/admin/ui/list/RowSelect.svelte), `select` on `Table`), with "all on this page" in the heading of that column. What the box selects is said to a screen reader only. A grid of cards has no column headings: there "all on this page" is the first control of the form for several rows, under the grid.
- Actions on several rows take no room above the list. Their form stands under the list; with JavaScript it is out of sight until a row is selected and then stays at the bottom of the window.
- What the list is, in a sentence, waits behind an ⓘ: `listInfo` puts it beside the title of the screen when the list has no heading of its own. Figures about the list and the forms that add to it from outside stand under it (`after`), with the primary action beside the title leading there.
- Lists that share a subject, such as payments and gifts that recur, are tabs on a line of their own between the title and the filters. Such a screen has that one line more: its first row starts within about 250 px.
- **Do** put a longer explanation of the list behind the ⓘ of `listInfo`. **Don't** put an introduction, an upload form or a second heading between the title and the list.
- **Catalogue**: `_ui/overview`.
- **In the code: on every list.** Pages and articles start at 192 px, with rows of 49 px. Donations, gifts that recur, campaigns, announcement bars, supporters, subscribers, people, connections, team and the log start within their budget, measured by [`list-order.ts`](../../apps/web/e2e/lib/lists/list-order.ts). Media as a list starts at 191 px with rows of 49 px, measured by [`media/list-order.ts`](../../apps/web/e2e/lib/media/list-order.ts); its thumbnail stands inside the title's link and is as high as a target. Media as a grid keeps its count on a line above the cards.

Menus, sections, groups, campaigns, access and the trash are within the budget.

## Bar

One row over every screen, beside the menu: at its start which site this is, the language of its content and the way to the site itself, at its end the notifications and the account. An edit screen has its own part between the two ([edit bar](#edit-bar)), so nothing moves from one screen to the next.

- **Component**: [`TopBar`](../../apps/web/src/lib/admin/ui/bar/TopBar.svelte), drawn by the shell. What it shows comes from one context, [`shell.ts`](../../apps/web/src/lib/admin/ui/bar/shell.ts), because an edit screen has to draw the same two ends itself: the shell is rendered before the screen in it, so without JavaScript nothing of the screen could still reach a bar the shell drew.
- **Tokens**: `--bar-height` for the bar and for the head of the menu beside it, on `--color-surface-bg` with one hairline under both; `--bar-room` for what that leaves above and under a control, which it keeps where large text or a wide font gives a bar another line; the name of the site at `--step-1`; the chosen language as the current row of the menu, `--color-selected-fg` on `--color-selected-bg`, so the filled green stays with the main action.
- **It stays in view** while the screen scrolls, from 60rem wide and 24rem high. `--bar-covers` says how much of the screen it covers, and whatever lands under it or stays in view with it starts there: a fragment, the focus, the formatting bar of a text.
- **It is always one row.** When it gets full the name of the site gives way, over at most two lines, then the words of the link to the site, over two as well, and on an edit screen those of the publication button. Nothing else shrinks and no word breaks.
- **The menu lies over the bar**, so the word beside an icon of the collapsed menu can be read. The panel of the account lies over the page; Escape closes it and gives the focus back, and so does going on beside it.
- **Below 60rem** the row is the name of the site and Menu, beside each other whatever the name is: a word with no room breaks, with a hyphen and by the rules of the site's own language. Only at 200% text on 320 px may Menu take a row of its own. What else is in the bar are the first rows of that menu, each with its word, and the menu lies over the page. A dot on Menu says that something in there is new.
- On a site that is not public yet one line under the bar says so on every screen. The way in is the link to the site in the bar.
- **Do** leave the bar to the shell. **Don't** add a destination to it, or repeat what it says: the name of the site in a path, a link to the front page on a screen.
- **Catalogue**: over `_ui` itself.
- **In the code: yes**, in both environments, the site and its newsletter. [`top-bar.ts`](../../apps/web/e2e/lib/navigation/top-bar.ts) measures that it is one row with a long name, and that it stands in the same place on every kind of screen, beside a [menu](#menu) of one width.

## Menu

The way to every screen of a site, on the left of all of them. Sixteen entries are always in sight; the screens of Manage and Settings open beside the one they belong to. Chosen: a panel over the page with the sixteen screens of Manage in three columns under a heading each, 550 px wide and 260 px high. Not chosen: opening them in the menu itself, which made it 1280 px high and gave it a scrollbar on every laptop, and one list under the other, where the first group starts half a screen above the entry it belongs to.

- **Component**: [`NavGroup`](../../apps/web/src/lib/admin/ui/nav/NavGroup.svelte), a `<details>` per entry with screens under it. Which screens, in which group and for whom is one list, [`nav.ts`](../../apps/web/src/lib/admin/nav.ts), which the page of Manage draws as cards under the same headings.
- **Tokens**: the panel is a popover, on `--color-surface-bg` with `--color-border-strong`, `--radius-lg` and `--shadow-2`. Where you are is `--color-selected-fg` on `--color-selected-bg`, in the menu and in the panel; the entry whose panel is open is on `--color-muted-bg`.
- **By a press or a key, never by hovering**, and one at a time. The panel is closed when a screen loads. Escape closes it and gives the focus back to its entry, and going on beside it closes it too; without JavaScript the entry itself does, and so does the other one.
- The chevron of these two entries points to the right, because that is where their screens open. In the menu of a phone it points down, as on a [fold](#fold).
- The first row of a panel is the page of the entry itself. A group none of whose screens a member may open is not there, heading included.
- **The column is as wide on every screen**: as its longest label, set in bold as the current one is, so nothing beside it moves.
- **Below 60rem** the same screens stand in the menu, under their entry. It opens on where you are, and stays open until you close it.
- **Do** put a new screen of management in one of the three groups. **Don't** add a main entry without taking one away: a row more no longer fits 1280 × 720. **Don't** open a third level.
- **Catalogue**: `_ui#ui-navigation`, which shows it as on a phone.
- **In the code: yes.** [`side-panel.ts`](../../apps/web/e2e/lib/navigation/side-panel.ts) measures that no entry moves, that every screen in a panel is in the window with nothing over it, also beside the collapsed menu, and what closes it; [`menu-rows.ts`](../../apps/web/e2e/lib/navigation/menu-rows.ts) that the menu has sixteen rows and no scrollbar at 1280 × 720.

### Head of the menu

The name of the product, as high as the [bar](#bar) beside it, and the way to the list of sites. An installation that turns on [`ADMIN_DREAMKIT_MENU`](../reference/platform-api.md) has there the menu that every service of Dreamkit has: the portal, the guides, support and this one, last and marked as where you are.

- **Component**: [`MenuHead`](../../apps/web/src/lib/admin/ui/dreamkit/MenuHead.svelte), with [`Services`](../../apps/web/src/lib/admin/ui/dreamkit/Services.svelte) for its rows and [`MenuEnd`](../../apps/web/src/lib/admin/ui/dreamkit/MenuEnd.svelte) for the same rows on a phone.
- **Tokens**: the look is the stylesheet those services share, [`menu.css`](../../apps/web/src/lib/admin/ui/dreamkit/menu.css), with the colours of the admin. The panel is the same popover as that of an entry, 20rem wide. This service is in bold on `--color-muted-bg`, with the words "You are here".
- It opens and closes as the panel of an entry does, and hangs on the window, right under the head. The head holds its place in a box that scrolls, and that box cuts off what hangs on the head, on iPadOS even a panel that is `fixed`. So [`nav.js`](../../apps/web/static/_admin/nav.js) puts the open panel in the top layer of the browser. Without JavaScript an iPad whose menu scrolls shows only a part of it.
- **The portal, the guides and support open in a tab of their own**, as every link out of the admin does, and say so to a screen reader. Safari does not ask about unsaved words when a link leads to another site. The panel closes behind them. This service stays in the same tab.
- In the collapsed menu the head is its grid, with its word beside it as at every other icon.
- **Below 60rem** there is no head. The services are the last rows of the menu, in sight without another press.
- **Do** take over a new version of the shared stylesheet whole. **Don't** change it: what the admin needs to differ stands in [`dreamkit-menu.css`](../../apps/web/src/lib/admin/ui/dreamkit/dreamkit-menu.css).
- **Catalogue**: beside `_ui` itself.
- **In the code: yes.** [`dreamkit-menu.ts`](../../apps/web/e2e/lib/navigation/dreamkit-menu.ts) measures that every row is in the window with nothing over it, in full, beside the collapsed menu, with the menu and the page scrolled and on a phone, that the menu cannot cut the panel off, and what closes it; [`menu-head.test.ts`](../../apps/web/src/lib/admin/ui/dreamkit/menu-head.test.ts) that without the setting the head is the link alone, and which services open in a tab of their own.

## Page header

Where you are, the one `h1` and the primary action, in the same place on every screen.

- **Component**: [`PageHeader`](../../apps/web/src/lib/admin/ui/page/PageHeader.svelte), which holds `Breadcrumb`. A page pattern renders it; only a screen without a pattern calls it.
- **Tokens**: `h1` at `--step-2`; breadcrumb at `--step--1`; the line of the title `--tap` high; an optional line under the title in `--color-muted-fg`, at most `--measure` wide; 0.75rem to what follows on a list, `--space-3` elsewhere.
- The breadcrumb stands on the line of the title and before it: the path ends at the `h1`, and its last item is not drawn a second time. It starts one step under the site, which the [bar](#bar) names already, so a screen that the menu leads to has none. The title stands at the same height with and without a path, in the middle of its line.
- The primary action stands at the end of the title's line, also when a line of explanation follows. Other links beside it are `secondary` or `link`.
- **Do** give a screen one filled button. **Don't** place the primary action under the explanation or repeat the title as a section heading.
- **Catalogue**: the top of `_ui`, and every page of `_ui/<pattern>`.
- **In the code: partly.** The place of title and action is right wherever `actions` is used. The breadcrumb is missing on a person and a group of people, on one level of access, one welcome mail, the submissions and mails of a form, the trash and the result of an action on several items. Domains puts its action under the text.

## Edit bar

An item's own part of the [bar](#bar) on its edit screen: back to where it stands, and what can be done with it.

- **Component**: [`ItemBar`](../../apps/web/src/lib/admin/ui/bar/ItemBar.svelte) in the `bar` of `EditPage`, with a [`PublicationButton`](../../apps/web/src/lib/admin/ui/feedback/PublicationButton.svelte) in its `dock`. It draws the two ends of the bar itself.
- **Tokens**: one row with the ends while there is room for it, which is 87em of workspace; the save state at `--step--1` in `--color-muted-fg`, on two lines at most.
- The order is back, preview, save, publish. The link to the site leads to the item itself, where it is live, in the language being edited, in a new tab. The languages are the item's own, with a sign at one that is missing, and changing language saves first.
- **Without that room** the item's part is a second row, and that row is the one that stays in view: save and publish stay in reach and only one row covers the text.
- **Below 60rem** the second row holds back, the languages and the preview, and stays as long as it is one row. Save, publish and the save state are one line at the bottom of the window, also at 200% text; in a window lower than 22rem they scroll along. The words of the publication button take a second line inside the button before that line does.
- The publication button opens the publication panel in every state and says what is left to do there: "Publish…" for a draft, "Publish changes…" for changes, saved or just typed, and otherwise a quiet "Published" or "Scheduled". The server knows every state but the typed one, which the script adds. The two sets of words share one place, so nothing moves while someone types. Save is always available: a change the script misses must not cost work.
- What the button names, the panel can do ([`PublicationActions`](../../apps/web/src/lib/admin/ui/feedback/PublicationActions.svelte)). Publishing, planning and offering save the form first, so with something typed, or after a refused save, the panel has the actions it would have after a save: nobody has to save before publishing.
- After a plain save the save state says so and there is no notice. Publishing, planning and anything that went wrong do have one.
- The title is a field of the screen, so the `h1`, which says what is edited, is out of sight at the start of `<main>`.
- **Do** make the button filled only while something is left to publish. **Don't** say in a badge what the publication button says already.
- **Catalogue**: `_ui#ui-item-bar`, without the two ends.
- **In the code: yes.** An edition of the newsletter has a row of its own.

## Section

A part of a screen that has a subject of its own.

- **Component**: [`Section`](../../apps/web/src/lib/admin/ui/page/Section.svelte) for facts, rows and tables; [`SettingsSection`](../../apps/web/src/lib/admin/ui/page/SettingsSection.svelte) for a form with its own save (see [Form section](#form-section)).
- **Tokens**: heading `--step-1`; count and the one line of explanation `--step-0` in `--color-muted-fg`; `--space-1` between heading, line and content; `--space-4` between sections.
- A section closes up its direct children to `--space-1`: a list of cards or a block with a rhythm of its own goes in one element inside it.
- **Do** say in one line what the section is for and put the rest behind `info`. **Don't** write a bare `<h2>` in a route, or give a screen with one section a section heading.
- **Catalogue**: `_ui#ui-status-lines`.
- **In the code: yes, except where a heading belongs to another pattern.** A bare `<h2>` is left in the panels of an edition and in the media editor (a [form section](#form-section)), in dialogs, notices and the side panels of an item, and on `access/[id]`, `media/[id]`, `media/video`, the edit screen, `CampaignPanel`, `GivingFigures` and `assist`. `scripts/gates/web-rules.test.mjs` counts them per route, and the count only goes down.

## Card

A thing with a picture or a few facts, one among several.

- **Component**: [`Card`](../../apps/web/src/lib/admin/ui/display/Card.svelte) in a [`CardGrid`](../../apps/web/src/lib/admin/ui/display/CardGrid.svelte).
- **Tokens**: `--color-surface-bg`, `--border-width` in `--color-border`, `--radius-lg`, `--shadow-1`; padding `--space-1` by `--space-2`; title `--step-0`; `--space-2` between cards.
- With `href` the title is the one link and the whole card is its target.
- **Do** use cards for images and for destinations. **Don't** use them for equal records that are compared on their columns: that is a table.
- **Catalogue**: `_ui#ui-cards`.
- **In the code: yes.** API keys and domains are still cards where a table fits.

## Table

Equal things, compared on their columns. Chosen: small capitals as column headings, in a white card.

- **Component**: [`Table`](../../apps/web/src/lib/admin/ui/display/Table.svelte), always in its card, and with `stack` when its rows are records, so a row becomes a block on a narrow screen.
- **Tokens**: card on `--color-surface-bg` with `--border-width` in `--color-border` and `--radius`; column headings `--step--1`, capitals, `--color-muted-fg`, in a line `--tap` high; cells `--step-0` with `--space-2` beside them, a hairline between rows and none under the last. Inside a settings section or a group of fields the card falls away, because the outline is there already.
- A table is as wide as its card, however short its list. Only inside a settings section or a group of fields, where it has no card, is a `stack` table as wide as its content.
- A row of one line is 3rem high whatever it holds, in a table with `level` or `stack`: a title, a box or a row action is a target of `--tap` and takes the room the padding would, and every cell centres on the line. A row whose title wraps grows. A table of plain cells keeps 0.75rem above and below.
- What it is stands on the left as the row's heading and link, as wide as its cell. A time stands in the last column of facts, at the end of its cell and in `--color-muted-fg`: `time` on the column and `class="time"` on its cells. Figures use `numeric`.
- A badge about the thing itself, such as "Example" on what a new site started with, stands behind its title and inside its link. It goes to a line of its own when the title fills the first.
- **Do** hide the caption when it repeats the title (`hideCaption`). **Don't** style a heading, a cell or a width in the route.
- **Catalogue**: `_ui#ui-table`.
- **In the code: partly.** The look is the same on every screen. The list screens under [Page order](#page-order) mark their times; in forms, the trash and the tables inside a detail screen they stand left and unmuted.

## Rows in a card

A short list whose rows are read, not compared: waiting work, the latest actions.

- **Component**: [`Rows`](../../apps/web/src/lib/admin/ui/facts/Rows.svelte) with a [`Row`](../../apps/web/src/lib/admin/ui/facts/Row.svelte) per item: its content is what the row is, `state` and `time` are the other two facts. `ordered` on `Rows` is for a list whose order says something.
- **Tokens**: the card of a table; a row is 0.75rem by `--space-2`: what it is, its state in `--color-muted-fg`, the time at the end in `--color-muted-fg`. Below 36rem a row stacks.
- A row that holds more than facts, such as a stuck task with its error and its buttons, is a `block`: its parts stand under each other.
- **Do** use it for at most three facts per row. **Don't** use it where someone wants to sort or filter.
- **Catalogue**: `_ui#ui-rows`.
- **In the code: yes**, on status, notifications, the launch checklist and the results of the image editor.

## Navigation row

A list in which opening the row is the main thing to do, such as the fields of a form.

- **Component**: [`RowAction`](../../apps/web/src/lib/admin/ui/nav/RowAction.svelte).
- **Tokens**: title bold, facts under it in `--color-muted-fg`, `--space-2` around it, a chevron at the end, `--color-muted-bg` on hover.
- **Do** make the whole row one link without an underline and keep any other action outside it, with a tab stop of its own. **Don't** add an "Edit" button to a row that already opens.
- What else can be done with the row goes in `actions` and follows [Row actions](#row-actions): text links on the line of the title, before the chevron, on hover and focus. A row under 30rem has them under the title, always in sight. The question of a `ConfirmAction` opens under the actions, which stay where they were.
- A mark that says how the row stands, such as the open or ticked ring of a step, goes in `lead`: before the title, on its line and inside the link. The facts say the same in words. A row has a mark or `actions`, not both.
- One link that goes elsewhere, such as the manual, stands beside the row and underlined, or under it at the end where the row is narrow.
- **Catalogue**: `_ui#ui-navigation-row`, and `_ui#ui-widget-steps` for rows with a mark.
- **In the code: yes**, on forms, their fields and notifications, editions, newsletter lists and the first steps on the dashboard.

## Row actions

What can be done with one row of a table. Chosen: text links at the end of the row, one menu when the row is narrow.

- **Component**: [`RowActions`](../../apps/web/src/lib/admin/ui/display/RowActions.svelte), rendered twice by the route: with `menu` in the cell of the title and without it in the last column. The width of the table shows one of the two. A [navigation row](#navigation-row) renders it itself.
- **Tokens**: `Button` with `link`; `--space-1` between actions; the column is as wide as its buttons.
- In a list of work the menu's label stands at the end of the title's line and the open menu under it, so a row stays one line at every width a table has; below 40rem the menu stands under the title. A table with a column of boxes gives its width to that column, the count and the status first: its buttons show from 74rem, five of them from 80rem.
- A single action stays in its column at every width, gets no menu, and shows without hover once the row stacks.
- A dialog that a row action opens stands once, outside the table: `Dialog` without `trigger`, and a `Button` with `commandfor`.
- The links appear on hover and on focus, and are always visible on a screen without hover. They keep their place, so a row does not jump. On a list that is there for its actions, such as the revisions of an item, `shown` keeps them in sight.
- A destructive action is a `ConfirmAction` with `link`, last in the row.
- **Do** give the menu the name of its row. **Don't** put filled or outlined buttons in a row, or an action behind an icon alone.
- **Catalogue**: `_ui#ui-row-actions`.
- **In the code: partly.** Pages, articles, their trash and team use it. Forms has a quiet button in the row; the deliveries of a connection have outlined ones.

## Filter bar

- **Component**: [`FilterBar`](../../apps/web/src/lib/admin/ui/list/FilterBar.svelte), with [`FilterChips`](../../apps/web/src/lib/admin/ui/nav/FilterChips.svelte) under it.
- **Tokens**: one wrapping row without a frame or fill; labels `--step--1` in `--color-muted-fg` above their field; `--space-1` between lines and `--space-2` between fields.
- A `GET` form, so it filters without JavaScript and the filter is in the address. Search first, then the one or two filters used most, the rest behind "More filters", then the button.
- **Do** make the button `secondary` and show "Clear" as a `link` only when a filter is on. **Don't** stack the fields in a column or give them the width of a form.
- **Catalogue**: `_ui#ui-filter-chips`, and in place on `_ui/overview`.
- **In the code: yes.** Pages, articles, media, people, supporters, subscribers, donations, gifts that recur and the log use the component. Media shares the row with the switch between grid and list.

## Empty state

A list with nothing in it. Chosen: the full form everywhere, with an icon, a title, one sentence and the action that fills the list.

- **Component**: [`EmptyState`](../../apps/web/src/lib/admin/ui/feedback/EmptyState.svelte), through `empty` on `OverviewPage` or directly in a section.
- **Tokens**: the white card of a table; contents centred, `--space-1` apart, with `--space-4` above and below; icon and sentence in `--color-muted-fg`; title `--step-1`; the action a primary button.
- The action is left out for someone who may not perform it, and when the list fills by itself. A filter that finds nothing says so and offers to clear the filter; it is not an invitation to create something.
- **Do** say what will appear here and what it is good for. **Don't** leave a list at "Nothing here yet", or show the same action in the header as well.
- **Catalogue**: `_ui#ui-cards`.
- **In the code: component yes, screens partly.** Only campaigns, connections and menus fill in icon, sentence and action.

## Moment

A date or a time. Chosen: the place decides the form (owner's rule, 2026-12-29). Rejected: one form everywhere, which put "Thursday 19:46" in a list where only the day counts.

| Place                                                               | Form                                  | Function in `lib/admin/format.ts`                      |
| ------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------ |
| A list whose rows have a screen of their own; a status line         | "3 days ago", from a week on "22 Dec" | `formatWhen`                                           |
| A log, a history, what is planned, a list whose rows have no screen | "yesterday 09:12", "22 Dec, 14:05"    | `formatMoment`                                         |
| A table read by comparing dates: gifts, paid until                  | "22 Dec 2026" in every row            | `formatDay`                                            |
| The screen of one item, a sentence                                  | "22 December 2026 at 14:05"           | `formatFull`, with `weekday` where a plan is confirmed |

- `Moment` draws the first three: the short form for the eye, the whole date as `title` and as hidden words for a screen reader.
- The preference "Always the full date" wins over the short forms.
- The day is that of the operator's zone. Plain English is European English (`dateLocale` in core), on the site and in mail as well.
- **Don't** write a month in digits, or "ago" on a public page: a cached page makes it untrue.
- **Catalogue**: `_ui#ui-table`.

## Status line

How a part of the site stands when there is nothing to list.

- **Component**: [`StatusLine`](../../apps/web/src/lib/admin/ui/feedback/StatusLine.svelte); [`StatusSummary`](../../apps/web/src/lib/admin/ui/feedback/StatusSummary.svelte) for the verdict on a whole screen, in the same form.
- **Tokens**: the card of a table, 0.875rem by `--space-2`; a mark in a status pair; the sentence; the moment at the end in `--color-muted-fg`. `unknown` has a dashed border.
- **Do** use it for a state ("No task is stuck"). **Don't** use it for a list that can be filled, which is an empty state, or for the answer to an action, which is a `Notice`.
- **Catalogue**: `_ui#ui-status-lines`.
- **In the code: yes.**

## Action line

One sentence about work that waits in a list, and the way to the screen that does it. Chosen for the examples of a new site: "4 examples on this site you have not changed yet", with "Clear the examples" at the end.

- **Component**: [`ActionLine`](../../apps/web/src/lib/admin/ui/facts/ActionLine.svelte), in `intro` of `OverviewPage`.
- **Tokens**: the card of a table, 0.625rem by `--space-2`; the sentence, and at its end one `secondary` button, which takes a line of its own where the two do not fit; 0.75rem to what follows.
- It is the one thing above a list that is not its work, so it goes as soon as there is nothing left to do.
- **Do** say how many wait, and lead to a screen that shows what will happen before it happens. **Don't** use it for an action that is always there (the header), for a state (a status line) or for the answer to an action (a `Notice`).
- **Catalogue**: `_ui#ui-action-line`.
- **In the code: yes**, on pages and articles.

## Badge

- **Component**: [`Badge`](../../apps/web/src/lib/admin/ui/feedback/Badge.svelte).
- **Tokens**: a pill in a status pair with a `--border-width` line in its own colour, `--step--1`.
- A badge breaks between words only: a status of one word stays whole, and its column is as wide as that word. Alone in its cell it is one line where the table has columns, so a moment ("back from 4 January") stands in the column of the period and not in the badge.
- **Do** give each badge one property: the status and "changed since" are two badges. **Don't** let the colour say something the word does not.
- **Catalogue**: `_ui#ui-badges`.
- **In the code: yes.** The language codes in the content list are markup of their own.

## Key and value list

Facts about one thing. Chosen: two columns, stacked when narrow.

- **Component**: [`MetaList`](../../apps/web/src/lib/admin/ui/facts/MetaList.svelte).
- **Tokens**: the white card of a table with a hairline between pairs; the term in `--color-muted-fg` and normal weight in a narrow first column of 10rem, the value beside it; under 32rem the term stands above its value. Inside a section, card, widget, row, panel or dialog the card falls away, because the outline is there already; the hairlines stay.
- A value keeps the line breaks someone typed.
- **Do** write a value the way a person says it, with a link where there is something to open. **Don't** write a `<dl>` in a route, or put the values far from their terms.
- **Catalogue**: `_ui#ui-meta`.
- **In the code: component yes, screens partly.** API keys, giving figures and the advanced part of a form field have lists of their own.

## Action group

- **Component**: [`Actions`](../../apps/web/src/lib/admin/ui/display/Actions.svelte) with [`Button`](../../apps/web/src/lib/admin/ui/display/Button.svelte); [`ConfirmAction`](../../apps/web/src/lib/admin/ui/feedback/ConfirmAction.svelte) for what cannot be undone.
- **Tokens**: `--space-1` between buttons; every button `--tap` high with `--radius`. `primary` is filled in `--color-primary-bg`, `secondary` outlined, `link` bare in `--color-link`, underlined where it stands alone and under the pointer in a group, `danger` filled in `--color-danger-bg`.
- The action that completes the task comes first, then the others, then cancel as a `link`. A destructive action stands last, starts as a `secondary` button and is filled only on the button that carries it out.
- Labels stay whole. Buttons wrap as a whole, or stand in one column with `stack` once the group is narrower than 36rem.
- **Do** put the save at the end of the fields it saves. **Don't** place two filled buttons in one group, or hide a label behind an icon.
- **Catalogue**: `_ui#ui-buttons`, `_ui#ui-confirm`.
- **In the code: component yes, screens partly.** Deleting a media file starts as a filled danger button.

## Form section

- **Component**: [`SettingsSection`](../../apps/web/src/lib/admin/ui/page/SettingsSection.svelte) for a part with its own save, [`FormPage`](../../apps/web/src/lib/admin/ui/page/FormPage.svelte) for something new, [`Fieldset`](../../apps/web/src/lib/admin/ui/form/Fieldset.svelte) for a group and [`Field`](../../apps/web/src/lib/admin/ui/form/Field.svelte) for one control.
- **Tokens**: a white card with `--radius-lg` and `--space-2` padding, at most `--form-width`; heading `--step-1`; `--space-2` between fields. A group inside the card has a subheading and no outline; a hairline stands between one group and the next, and after a group that a single field follows. A group inside a group has only its subheading.
- `FormPage` draws the card. Where saving shows something to visitors it has a `second`, careful way beside the main button ("Save as draft"), and Enter in a field takes that one: a key never puts anything on the site. A form on another screen that is no `SettingsSection` takes the class `ui-form-card`. In a [fold](#fold) the summary is the subheading, and the legend is said to a screen reader only.
- **Do** order fields the way the site shows them and fold what rarely changes (`collapsed`). **Don't** draw a legend through a border, or give a two-digit number a full line.
- **Catalogue**: `_ui/settings`, `_ui/form`, `_ui#ui-form`.
- **In the code: components yes, screens partly.** The groups of the edit screen, a form's fields and the secret of a connection stand on the ground without a card.

## Fold

What few people change, behind one press on the spot it is about. Chosen: a surface over the full width with a chevron. Not chosen: the browser's own triangle, which 41 files showed or hid each in its own way.

- **Component**: [`Fold`](../../apps/web/src/lib/admin/ui/fold/Fold.svelte); a `Fieldset` with `collapsed` is one around a group of fields. The general rule, when to fold and when to use a tab, a panel, a dialog or a page of its own, is the owner's (29 December 2026): show what most people need, a required field and an error; fold a few settings that are rarely changed; when in doubt, show.
- **Tokens**: `--color-border-strong` with `--radius`; the whole surface is the target, at least `--tap` high. The chevron stands on the left and points down while the fold is closed, up while it is open; to the right it would mean another page.
- The label says what is behind it, never only "More", and does not change. Under it stands how things are now (`current`), as stored or filled in; without a state that line is absent.
- A refusal inside opens the fold (`open`). Never a fold inside a fold: show the inner part, or keep the empty places of a list in one fold. A group of [`Condition`](../../apps/web/src/lib/admin/forms/Condition.svelte) shows the places in use and one more, and has a fold of its own (`fold`) only where it stands in none. `outlineProblems` (`e2e/lib/admin/outline.ts`) refuses a fold in a fold on every route.
- A form that makes something new is folded behind a button (`button`), the screen's main action.
- In the row of a filter bar a closed fold is as wide as its words; open, it takes a line of its own.
- What opens but is no fold has its own component beside it: a row's menu, `ConfirmAction`, the parts of a block's card, `InsertPoint`, `HeroAltRow`, `NativeFields` and the navigation.
- **Do** fold on the spot the settings are about. **Don't** write a `<details>` in a screen; `scripts/gates/web-rules.test.mjs` refuses it.
- **Catalogue**: `_ui#ui-fold`.
- **In the code: yes.**

## Panel

One item of a list, open beside that list. For items someone works through one after another, where the order and the neighbours matter: the fields of a form. An item that is opened on its own, or that holds long texts in several languages, gets a page.

- **Component**: [`PanelPage`](../../apps/web/src/lib/admin/ui/page/PanelPage.svelte) for the screen and [`Panel`](../../apps/web/src/lib/admin/ui/page/Panel.svelte) for what is in it: a head with the kind, the name and Close, the fields, and a foot with Save.
- From 48rem the panel takes the right side, from the bar to the foot of the window; its fields scroll, its head and foot stay. Below that it stands in the place of the list, and the page scrolls. At 200% text on a phone and in a low window head and foot scroll along.
- It lies over nothing, so there is no focus trap. The open row has `aria-current`, the selected surface and a bar at its edge. Closing and saving bring the focus back to that row.
- Another row opens at once when nothing changed. Otherwise the panel asks first, at its top: save, stay or discard.
- Texts in several languages have one choice of language in the head. All of them are in the form, and switching needs no script and loses nothing.
- **Do** put what most people change in sight and the rest in a [fold](#fold) that says how it stands. **Don't** put a preview of the whole list in the panel; show the one item.
- **Catalogue**: `_ui/panel`.
- **In the code: on the fields of a form.**

## Leaving with something unsaved

Whoever leaves a screen with unsaved input is asked first. The browser does that, in its own words. On an iPad or iPhone it never does, so there the admin asks. Not chosen: the same question in every browser, because only the browser's own also comes with Back, reloading and closing the tab.

- **Component**: [`LeaveQuestion`](../../apps/web/src/lib/admin/ui/feedback/LeaveQuestion.svelte), a `Dialog` with `question`, once, in the shell. [`leave.js`](../../apps/web/static/_admin/leave.js) opens it before a link or a form takes the page away.
- A screen that holds input has one listener for `beforeunload` that objects while something is unsaved, and brings `leave.js` along, as `edit-screen.js` and `unsaved.js` do; a unit test sees to it. The listener serves both: the browser sends the event, and on an iPad `leave.js` does.
- Staying comes first, is the filled button and has the focus, so Enter and Escape keep the text. A `question` has no Close, because its answers close it.
- **Do** say on the button what happens: "Leave without saving". **Don't** ask where nothing is unsaved, nor on a link that drops the input on purpose (`data-discard`).
- **Catalogue**: `_ui#ui-dialog`.
- **In the code: yes.** [`leave.ts`](../../apps/web/e2e/lib/admin/leave.ts) has a browser that never asks. On an iPad itself Back, reloading and closing the tab go without a question: nothing in the page can hold them.

## Photo grid

The photos of a gallery as the editor arranges them. Chosen: a grid to look at and to order, with the fields of one photo in a dialog. Not chosen: a form per photo, which made a block of 24 photos 34,000 px high, and the layout of the carousel, in which nobody sees the whole series.

- **Component**: [`PhotoGrid`](../../apps/web/src/lib/admin/ui/photos/PhotoGrid.svelte), with [`PhotoDialog`](../../apps/web/src/lib/admin/ui/photos/PhotoDialog.svelte) for one photo and [`PhotoPicker`](../../apps/web/src/lib/admin/ui/photos/PhotoPicker.svelte) for the library; [`PhotoStrip`](../../apps/web/src/lib/admin/ui/photos/PhotoStrip.svelte) shows the block at rest.
- **Tokens**: a thumbnail of 4:3 on its focal point with `--radius-sm` and one line under it in `--step--1`; two columns on a phone, up to four where the block has the room. A dashed line in `--color-border-strong` marks what is empty: a gallery without photos, and the last tile, which adds.
- A tile has no field and says one thing: the description, that the photo is decorative, or in `--color-warning-fg` with a mark that the description is missing or that the last save refused the photo. A missing description never holds up a save (ADR 020 rule 3).
- The photo and "Edit" are one button. Moving and removing are in the tile's menu ([`ArrangeMenu`](../../apps/web/src/lib/admin/ui/display/ArrangeMenu.svelte), as in the row editor): whole words that submit to the `arrange` action of the screen, so they work without JavaScript. The form comes back with the focus on the photo it was about. With a script the grid stands where it was in the window from the first picture on ([`photo-place.js`](../../apps/web/static/_admin/photo-place.js)), so a drop does not look like a new page.
- A photo is dragged to its place with the mouse from anywhere on it. A finger scrolls the page there, so it takes the photo by the dots in its corner, which the mouse sees as the sign that dragging works ([`drag.ts`](../../apps/web/src/lib/admin/ui/photos/drag.ts)). The others make room while it hangs over them, and near the edge of the window the page scrolls along. The drop is a step of the same `arrange` action, so it ends in the order the menu gives. Escape breaks it off. **Don't** make dragging the only way: the menu stays, for a keyboard, a switch and a screen reader (WCAG 2.5.7).
- Files dropped on the grid are added to this gallery, and one file on a photo takes that photo's place: its dialog opens on the empty description, with "Undo". A full gallery says so and takes none (`static/_admin/block-drop.js`, `drop-replace.js`).
- The library is on the page once per gallery, whatever the number of photos. Ticks survive a search, the button counts them, and a photo the gallery has cannot be ticked.
- The dialog opens on the description, because that is what most photos lack. Previous, next and done stay in view at its foot (`foot` and `stay` on `Dialog`). Enter goes on to the next photo, and closing returns to the tile of the photo that was open.
- **Do** put the choices about the layout under the grid. **Don't** ask anything about a gallery that has no photos yet, or show the admin's grid as the site's carousel.
- **Catalogue**: `_ui#ui-photos`.
- **In the code: yes**, on every gallery, in a page and in an article.

## Screens without a page pattern

`OverviewPage`, `DetailPage`, `SettingsPage`, `FormPage`, `EditPage` and `SystemState` each own a header and an order. These screens place their parts themselves and move to a pattern when they are next rebuilt: the dashboard, the detail screens of a supporter, a donation, a connection and a submission, the list of forms, the campaign result, status, visits, notifications, launch, export, domains, management, the revisions of an item, the send screens of the newsletter and the overview of an edition, `media/video`, `media/create`, the submissions of a form, the preview and a single revision of a menu, and `content/[itemId]/assist` and `content/[itemId]/email`.

## What proves it

A change to a component here is checked in the catalogue by the UI gate of [`ui-gate.spec.ts`](../../apps/web/e2e/ui-gate.spec.ts): 320 CSS px and 200% text in both admin locales, whole labels, targets of 44 px, no word broken in a badge, axe in light and dark. The two heights of a menu row are proven per pointer by [`menu-rows.ts`](../../apps/web/e2e/lib/navigation/menu-rows.ts). On every admin route it also measures that a group of fields has no outline and that no card stands inside another outline ([`outline.ts`](../../apps/web/e2e/lib/admin/outline.ts)). The place of the title and its action and the gap under a list's own heading are measured by [`frame.ts`](../../apps/web/e2e/lib/lists/frame.ts), on screens with and without a path. The budget under [Page order](#page-order) is measured on the content list by [`page-order.ts`](../../apps/web/e2e/lib/content-admin/page-order.ts): the first row within 200 px, a row of one line within 52 px, the box in its own column, the form for several rows under the list, and a title without a line at rest. The other list screens are held to the first of those by [`list-order.ts`](../../apps/web/e2e/lib/lists/list-order.ts), with the layout gate at 320 CSS px in both text sizes: a screen that moves to the pattern is added to its list. Media as a list has the fuller check of the content list in [`media/list-order.ts`](../../apps/web/e2e/lib/media/list-order.ts), and the same form under its grid.
