// Site settings, site navigation, domains and locales.

export const site = {
  'admin.site.title': 'Site settings',
  'admin.site.brand': 'Logo and wordmark',
  'admin.site.logo': 'Logo',
  'admin.site.wordmarkFont': 'Wordmark font',
  'admin.site.active': 'Active',
  'admin.site.file': 'File',
  'admin.site.licence': 'Font licence',
  'admin.site.upload': 'Upload',
  'admin.site.replace': 'Replace',
  'admin.site.remove': 'Remove',
  'admin.site.theme': 'Theme',
  'admin.site.foreground': 'Text colour',
  'admin.site.background': 'Background colour',
  'admin.site.colours.role': 'Role',
  'admin.site.colours.contrast': 'Contrast',
  'admin.site.unit.px': 'px',
  'admin.site.unit.characters': 'characters',
  'admin.site.pass': 'passes',
  'admin.site.fail': 'fails',
  'admin.site.headingFont': 'Heading font',
  'admin.site.bodyFont': 'Body font',
  'admin.site.font.uploaded':
    'This site uses its own font: {family}, uploaded by the platform administrator. The choice here only applies to email and the share card.',
  'admin.site.font.specimen': 'Together we stand stronger',
  'admin.site.font.weightUnavailable':
    'The heading font has no face in this heading weight. Choose another weight or another font.',
  'admin.site.dropCap': 'Drop cap on articles',
  'admin.site.dropCap.hint': 'A large first letter at the start of the text of every article.',
  'admin.site.dropCap.articles': 'On',
  'admin.site.dropCap.off': 'Off',
  'admin.site.pageTransitions': 'Transitions between pages',
  'admin.site.pageTransitions.hint':
    'When a visitor clicks to another page, it fades in while the header and footer stay put. Visitors who asked their device for less motion never see it.',
  'admin.site.pageTransitions.on': 'On',
  'admin.site.pageTransitions.off': 'Off',
  'admin.site.group.chrome': 'Header and footer',
  'admin.site.chrome.header': 'Header colour',
  'admin.site.chrome.header.hint':
    'The colour pair of the bar with the site name and menu at the top of every page.',
  'admin.site.chrome.footer': 'Footer colour',
  'admin.site.chrome.footer.hint': 'The colour pair of the footer at the bottom of every page.',
  'admin.site.captionFont': 'Caption typeface',
  'admin.site.captionFont.hint':
    'The typeface of captions and credits under photos, videos and galleries.',
  'admin.site.captionFont.body': 'As the body text',
  'admin.site.captionFont.mono': 'Monospace (typewriter)',
  'admin.site.buttonShape': 'Button shape',
  'admin.site.buttonShape.theme': 'Theme corner radius',
  'admin.site.buttonShape.pill': 'Pill',
  'admin.site.cardStyle': 'Article cards',
  'admin.site.cardStyle.hint':
    'How a card stands on the page in an overview, under an article and on an author page.',
  'admin.site.cardStyle.surface': 'Panel in the surface colour',
  'admin.site.cardStyle.outline': 'Frame with a line',
  'admin.site.cardStyle.plain': 'Plain, without a frame',
  'admin.site.cardStyle.primary': 'Panel in the primary colour',
  'admin.site.cardImage': 'Image on an article card',
  'admin.site.cardImage.hint':
    'Every card gets the same image area; the image fills it around its focal point.',
  'admin.site.cardImage.3:2': 'Landscape (3:2)',
  'admin.site.cardImage.16:9': 'Widescreen (16:9), like a video still',
  'admin.site.headingCase': 'Headings and buttons',
  'admin.site.headingCase.hint':
    'How headings, card titles and buttons are set. Capitals only change how they look; the text itself stays as written.',
  'admin.site.headingCase.normal': 'As written',
  'admin.site.headingCase.upper': 'In capitals',
  'admin.site.images': 'Images',
  'admin.site.defaultImage': 'Default image',
  'admin.site.defaultImage.hint':
    'The image a page or article without its own featured or share image uses, for instance when shared on social media.',
  'admin.site.defaultImage.save': 'Save image',
  'admin.site.workCredits': 'Credit the work shown and its maker',
  'admin.site.workCredits.hint':
    'For a site that shows artworks or other works: an image then gets a second credit with the title and maker of the work, besides the maker of the image.',
  'admin.site.identity': 'Logo in the header',
  'admin.site.logoHasName': "The logo contains the site's name",
  'admin.site.logoHasName.hint':
    'The header then shows the logo alone, without the name beside it; screen readers still hear the name.',
  'admin.site.saveIdentity': 'Save logo setting',
  'admin.site.social': 'Social media',
  'admin.site.saveSocial': 'Save social media',
  'admin.site.social.hint':
    'A profile that is filled in shows as an icon under "Follow us" in the footer; an empty field shows nothing. A profile is an https address.',
  'admin.site.social.email': 'Email address',
  'admin.site.social.website': 'Website',
  'admin.site.mode.light': 'Light colours',
  'admin.site.mode.dark': 'Dark colours',
  'admin.site.role.body': 'Body',
  'admin.site.role.surface': 'Surface',
  'admin.site.role.primary': 'Primary',
  'admin.site.role.accent': 'Accent',
  'admin.site.role.muted': 'Muted',
  'admin.site.role.warning': 'Warning',
  'admin.site.role.link': 'Link',
  'admin.site.role.focus': 'Focus',
  'admin.site.role.ctaHighlight': 'Highlighted call to action',
  'admin.site.role.heading': 'Headings',
  'admin.site.role.leadStory': 'Main story of an overview',
  'admin.site.role.splitHeader': 'Split header',
  'admin.site.role.campaignForm': 'Campaign form',
  'admin.site.role.campaignProgress': 'Campaign progress',
  'admin.site.role.campaignProgressFill': 'Campaign progress bar fill',
  'admin.site.role.card': 'Card {n}',
  'admin.site.cards.hint':
    'Cards 1 to 4 are the colours of an action row, card after card; a row with more cards than colours starts again at the first. Leave both fields empty to leave a card out; without card colours a card is primary and a bar accent.',
  'admin.site.group.chart': 'Chart colours',
  'admin.site.chart.hint':
    'The colours of the chart block, per mode. Leave a field empty and the colour follows from the colours above; the last column shows what a chart draws. Every colour needs 3:1 on the page, and colours side by side must stay apart, also for readers with a colour vision deficiency.',
  'admin.site.chart.slot': 'Colour',
  'admin.site.chart.choice': 'Own choice',
  'admin.site.chart.drawn': 'In a chart',
  'admin.site.chart.derived': 'derived, {value},',
  'admin.site.chart.indistinct.normal': '{a} and {b} are hard to tell apart.',
  'admin.site.chart.indistinct.protan':
    '{a} and {b} are hard to tell apart for readers who are red-blind (protanopia).',
  'admin.site.chart.indistinct.deutan':
    '{a} and {b} are hard to tell apart for readers who are green-blind (deuteranopia).',
  'admin.site.chart.indistinct.tritan':
    '{a} and {b} are hard to tell apart for readers who are blue-blind (tritanopia).',
  'admin.site.chart.derivedFails': 'Choose a colour of your own for one of them.',
  'admin.site.chart.refused':
    'A chart colour you chose does not pass the check: see the notes under the chart colours.',
  'admin.site.field.baseSize': 'Base text size',
  'admin.site.field.scaleRatio': 'Type scale',
  'admin.site.field.measure': 'Text width',
  'admin.site.field.radius': 'Corner radius of panels and cards',
  'admin.site.field.radius.hint': 'Images too. Buttons and fields follow up to 12 px.',
  'admin.site.field.density': 'Spacing density',
  'admin.site.field.headingWeight': 'Heading weight',
  'admin.site.saveTheme': 'Save theme',
  'admin.site.chrome': 'Footer text',
  'admin.site.saveChrome': 'Save footer text',
  'admin.site.chrome.menus': 'The menus of the header and footer are set under',
  'admin.site.brand.colours': 'The colours of the site are chosen under',
  'admin.site.theme.logo': 'The logo of the site is set under',
  'admin.site.footer': 'Footer text',
  'admin.site.conflict':
    'These settings changed in another session. Review your values and reload before saving.',
  'admin.site.invalid': 'Check the fields and colour contrast.',
  'admin.site.saved': 'Settings saved.',
  'admin.navigation.title': 'Navigation',
  'admin.navigation.intro':
    'The menus of your site. Build a menu here; the same menu can later be shown in the header and in the footer.',
  'admin.navigation.menus': 'Menus',
  'admin.navigation.newMenu': 'New menu',
  'admin.navigation.newMenu.intro': 'Name the menu first; you add its items on the next screen.',
  'admin.navigation.newMenu.submit': 'Create menu',
  'admin.navigation.empty': 'No menus yet',
  'admin.navigation.empty.body':
    'A menu is a list of links, such as the main menu or the links in the footer.',
  'admin.navigation.column.name': 'Menu',
  'admin.navigation.column.items': 'Items',
  'admin.navigation.column.used': 'Used in',
  'admin.navigation.placement.main': 'Main navigation',
  'admin.navigation.placement.actions': 'Action buttons',
  'admin.navigation.placement.footer': 'Footer',
  'admin.navigation.placement.legal': 'Legal links',
  'admin.navigation.placement.prefooter': 'Pre-footer',
  'admin.navigation.notPlaced': 'Not placed',
  'admin.navigation.notPlaced.long': 'This menu is not placed anywhere yet.',
  'admin.navigation.usedIn':
    'Used in: {places}. A change here shows in each of them once published.',
  'admin.navigation.items': 'Items',
  'admin.navigation.items.intro':
    'In the order visitors see them, with the text they read in {locale}.',
  'admin.navigation.items.empty': 'This menu has no items yet',
  'admin.navigation.items.empty.body': 'Add a link to a page, or a group to put links under.',
  'admin.navigation.subItemsOf': 'Sub-items of {name}',
  'admin.navigation.addLink': 'Add link',
  'admin.navigation.addGroup': 'Add group',
  'admin.navigation.editLink': 'Edit link',
  'admin.navigation.editGroup': 'Edit group',
  'admin.navigation.edit': 'Edit',
  'admin.navigation.save': 'Save',
  'admin.navigation.saved':
    'Saved as a draft. Nothing changes on the site until the navigation is published.',
  'admin.navigation.merged': 'Saved, together with a change someone else made in the meantime.',
  'admin.navigation.rename': 'Save name',
  'admin.navigation.remove': 'Remove',
  'admin.navigation.remove.question': 'Remove this item from the menu?',
  'admin.navigation.remove.questionSub': 'Remove this item and its sub-items from the menu?',
  'admin.navigation.remove.confirm': 'Yes, remove',
  'admin.navigation.delete': 'Delete menu',
  'admin.navigation.delete.question': 'Delete this menu and all its items?',
  'admin.navigation.delete.confirm': 'Yes, delete menu',
  'admin.navigation.delete.placed':
    'This menu is in use on the site. Choose another menu for those places first.',
  'admin.navigation.move.up': 'Move up',
  'admin.navigation.move.down': 'Move down',
  'admin.navigation.move.in': 'Make sub-item',
  'admin.navigation.move.out': 'To top level',
  'admin.navigation.kind.group': 'Group',
  'admin.navigation.leadsTo': 'Leads to {target}',
  'admin.navigation.noLabel': '(no text)',
  'admin.navigation.system.home': 'Home page',
  'admin.navigation.system.search': 'Search page',
  'admin.navigation.source.own': 'Own menu text',
  'admin.navigation.source.featured': 'Featured title of the page',
  'admin.navigation.source.title': 'Page title',
  'admin.navigation.source.system': 'Standard name',
  'admin.navigation.state.unpublished': 'Page not published',
  'admin.navigation.state.restricted': 'Members only: visitors see the introduction',
  'admin.navigation.state.missing': 'Page no longer exists',
  'admin.navigation.state.noLabel': 'No text in {locale}',
  'admin.navigation.field.name': 'Name',
  'admin.navigation.field.name.hint': 'For you and your team; visitors never see it.',
  'admin.navigation.field.label': 'Menu text',
  'admin.navigation.field.label.in': 'Menu text ({locale})',
  'admin.navigation.field.label.hint':
    'Leave empty to use the title of the page. An address needs a text of its own.',
  'admin.navigation.field.label.inherits': 'Leave empty to use the title of the page: "{title}".',
  'admin.navigation.field.label.inheritsRestricted':
    'Leave empty to use the title of the page: "{title}". The page is for members only: visitors see the link and the introduction.',
  'admin.navigation.field.label.groupHint': 'The text above the sub-items.',
  'admin.navigation.field.url.hint': 'Starts with / for a place on this site, or with https://.',
  'admin.navigation.field.anchor': 'Where on the page',
  'admin.navigation.field.anchor.hint':
    'The link opens the page at this part. Changed the page? Save first, then choose a part of it.',
  'admin.navigation.anchor.none': 'At the top',
  'admin.navigation.anchor.option': '{type}: {text}',
  'admin.navigation.anchor.gone': 'A part that is gone',
  'admin.navigation.anchor.empty': '{part} (shows nothing on the site now)',
  'admin.navigation.anchor.unpublished':
    'Once the page is published in {locale}, you can choose where on it the link lands.',
  'admin.navigation.anchor.later':
    'After saving a link to a page, you can choose where on that page it lands.',
  'admin.navigation.group.intro':
    'A group is a text without a link of its own. Add links, then make them sub-items of the group.',
  'admin.navigation.error.conflict':
    'Not saved: someone changed the same part of the navigation in the meantime. What they saved is shown now; check it, then try again.',
  'admin.navigation.error.invalid':
    'Not saved: with what was changed in the meantime this no longer fits. Reload the page and try again.',
  'admin.navigation.error.nameRequired': 'Give the menu a name.',
  'admin.navigation.error.labelRequired':
    'A group and an address have no title to take over: fill in the menu text.',
  'admin.navigation.error.address': 'Fill in an address that starts with / or https://.',
  'admin.navigation.error.targetRequired': 'Choose where the link leads.',
  'admin.navigation.error.targetGone': 'That page no longer exists. Choose another one.',
  'admin.navigation.error.menuPlaced':
    'This menu is in use on the site. Choose another menu for those places first.',
  'admin.navigation.error.menuPublished':
    'This menu is on the site in a published language. Take it out of its place and publish that first.',
  'admin.navigation.error.budget':
    'Not saved: the navigation has reached its maximum number of menus or items.',
  'admin.navigation.error.actions':
    'Not saved: the action buttons take at most two links, without sub-items or groups.',
  'admin.navigation.error.yours': 'What you typed: {text}',
  'admin.navigation.error.notAZone':
    'Not saved: the pre-footer must be a zone. Choose one from the list.',
  'admin.navigation.error.yoursChoices': 'What you chose: {choices}.',
  'admin.navigation.error.publish':
    'Not published: first fix what is marked "Blocks publication" below.',
  'admin.navigation.error.revisionGone': 'That version of the navigation does not exist.',
  'admin.navigation.overview.published': 'Published in {locale}.',
  'admin.navigation.overview.offline': 'Taken offline in {locale}.',
  'admin.navigation.overview.restored':
    'Restored as the draft. Nothing changes on the site until you publish it.',
  'admin.navigation.placements': 'Placements',
  'admin.navigation.placements.intro':
    'Where the draft shows each menu. The same menu can stand in several places.',
  'admin.navigation.placements.edit': 'Change placements',
  'admin.navigation.placements.submit': 'Save placements',
  'admin.navigation.placements.none': 'None',
  'admin.navigation.placements.noMenus': 'Make a menu first; then choose where it appears.',
  'admin.navigation.placements.main.hint':
    'The whole menu opens as a panel. The items ticked below also stand in the bar when there is room.',
  'admin.navigation.placements.bar': 'In the bar',
  'admin.navigation.placements.bar.hint':
    'Top-level items of {menu}. After choosing another menu, save first, then tick its items.',
  'admin.navigation.placements.bar.empty': 'This menu has no items yet.',
  'admin.navigation.placements.actions.hint':
    'A menu of at most two links without sub-items: the first is the main button, the second the other.',
  'admin.navigation.placements.footer.hint':
    'Up to four columns, in this order. Leave a column on "None" to skip it.',
  'admin.navigation.placements.column': 'Column {n}',
  'admin.navigation.placements.column.menu': 'Menu of column {n}',
  'admin.navigation.placements.column.title': 'Title of column {n} ({locale})',
  'admin.navigation.placements.column.title.hint': 'Optional; stands above the column.',
  'admin.navigation.placements.legal.hint': 'Privacy, terms and other legal links, in small print.',
  'admin.navigation.publication': 'Publication',
  'admin.navigation.placements.prefooter.zone': 'Zone',
  'admin.navigation.placements.prefooter.hint':
    'The strip between the content and the footer of every page and article. Zones are made under Zones.',
  'admin.navigation.publication.intro':
    'Per language: which version visitors get once the site uses these menus, and whether the draft has changes since.',
  'admin.navigation.column.language': 'Language',
  'admin.navigation.column.live': 'Live',
  'admin.navigation.column.draft': 'Draft',
  'admin.navigation.live.none': 'Not published',
  'admin.navigation.draft.same': 'Same as live',
  'admin.navigation.draft.ahead': 'Has changes',
  'admin.navigation.draft.blocked': 'Cannot be published yet',
  'admin.navigation.previewIn': 'Preview {locale}',
  'admin.navigation.revisions': 'Versions',
  'admin.navigation.revisions.intro':
    'The newest versions of the draft, newest first. Every saved step makes one.',
  'admin.navigation.revisions.all': 'All versions',
  'admin.navigation.column.when': 'Saved',
  'admin.navigation.column.notes': 'Notes',
  'admin.navigation.revision.current': 'Current draft',
  'admin.navigation.revision.merged': 'Merged with a change made at the same time',
  'admin.navigation.revision.restoredFrom': 'Restored from the version of {when}',
  'admin.navigation.revision.restored': 'Restored from an older version',
  'admin.navigation.revision.liveIn': 'Live in {locales}',
  'admin.navigation.revision.view': 'View',
  'admin.navigation.revision.title': 'Version of {when}',
  'admin.navigation.revision.intro':
    'What this version shows visitors in {locale}, with the pages as they are published now. Restoring copies it into a new draft.',
  'admin.navigation.revision.isCurrent': 'This is the current draft.',
  'admin.navigation.restore': 'Restore as draft',
  'admin.navigation.restore.question':
    'Make this version the draft? The current draft stays in the list of versions, and nothing goes live until you publish.',
  'admin.navigation.restore.confirm': 'Yes, restore',
  'admin.navigation.preview.title': 'Preview in {locale}',
  'admin.navigation.preview.intro':
    'What visitors in {locale} will see when this draft is published: only published pages, with their published titles.',
  'admin.navigation.preview.live': 'Live in {locale}: the version of {when}.',
  'admin.navigation.preview.notLive': 'Not published in {locale} yet.',
  'admin.navigation.preview.same': 'The draft is what is live.',
  'admin.navigation.preview.ahead': 'The draft has changes that are not live.',
  'admin.navigation.preview.nothing': 'Nothing is placed here.',
  'admin.navigation.preview.empty': 'Shows nothing in this language.',
  'admin.navigation.preview.bar': 'In the bar',
  'admin.navigation.preview.primary': 'Main button',
  'admin.navigation.preview.secondary': 'Other button',
  'admin.navigation.preview.untitled': 'Column without a title',
  'admin.navigation.preview.menu': 'Menu: {menu}',
  'admin.navigation.problems': 'Left out',
  'admin.navigation.problems.intro':
    'Items of placed menus that visitors in {locale} will not see.',
  'admin.navigation.problems.none': 'Every item of the placed menus is shown.',
  'admin.navigation.problem.blocking': 'Blocks publication',
  'admin.navigation.problem.where': '{item} in {menu}',
  'admin.navigation.problem.label-missing':
    'It has no text in {locale}; add one before publishing.',
  'admin.navigation.problem.target-unavailable': 'Its page is not published in {locale}.',
  'admin.navigation.problem.children-unreachable':
    'Its page is not shown and it has no text of its own in {locale}, so its sub-items are left out too.',
  'admin.navigation.problem.anchor-missing':
    'The part of the page it pointed to is gone; it leads to the top of the page.',
  'admin.navigation.problem.anchor-empty':
    'The part of the page it points to shows nothing on the site now, for example an image that is not public; it leads to the top of the page.',
  'admin.navigation.problem.target-unknown':
    'Its page no longer exists; choose another one before publishing.',
  'admin.navigation.publish': 'Publish in {locale}',
  'admin.navigation.publish.noRight':
    'Publishing needs the right to publish. Someone who has it can put this draft live.',
  'admin.navigation.unpublish': 'Take offline in {locale}',
  'admin.navigation.unpublish.question':
    'Take the menus offline in this language? Visitors then see no menus there until you publish again.',
  'admin.navigation.unpublish.confirm': 'Yes, take offline',
  'admin.domains.title': 'Domains',
  'admin.domains.visibility.title': 'Who sees the site',
  'admin.domains.visibility.public': 'The site is public: anyone can view it.',
  'admin.domains.visibility.closed':
    'The site is not public: only you and your team see it. Visitors get one fixed page at every address, without your name or content.',
  'admin.domains.visibility.notAllowed':
    'You cannot make it public now: that is switched off for this site. Ask your host to switch it on.',
  'admin.domains.visibility.open': 'Make the site public',
  'admin.domains.visibility.examples': 'May the examples go first?',
  'admin.domains.visibility.examples.left.one':
    '{n} example you have not changed can go. Otherwise visitors will see it too.',
  'admin.domains.visibility.examples.left.other':
    '{n} examples you have not changed can go. Otherwise visitors will see them too.',
  'admin.domains.visibility.examples.clear': 'Clear the examples first',
  'admin.domains.visibility.examples.keep': 'Make it public with the examples',
  'admin.domains.visibility.close': 'Close the site',
  'admin.domains.visibility.closeQuestion':
    'Visitors then see nothing of the site and can no longer send a form. Links to confirm or unsubscribe keep working.',
  'admin.domains.visibility.closeConfirm': 'Yes, close the site',
  'admin.domains.visibility.done.public': 'The site is public.',
  'admin.domains.visibility.done.closed': 'The site is no longer public.',
  'admin.domains.addresses': 'Site addresses',
  'admin.domains.intro':
    'The site is served on its primary hostname, its address; every other hostname redirects there. Add your own domain, set its DNS records, check them, and choose the address.',
  'admin.domains.kind.platform': 'platform hostname',
  'admin.domains.kind.custom': 'custom domain',
  'admin.domains.primary': 'primary',
  'admin.domains.verified': 'verified',
  'admin.domains.unverified': 'not verified yet',
  'admin.domains.dns.title': 'DNS records at your provider',
  'admin.domains.dns.txt': 'TXT record',
  'admin.domains.dns.cname': 'CNAME record',
  'admin.domains.dns.name': 'Name',
  'admin.domains.dns.value': 'Value',
  'admin.domains.dns.target': 'Points to',
  'admin.domains.dns.apex':
    'The bare domain cannot take a CNAME: use an ALIAS or ANAME record if your provider has one, otherwise the A and AAAA records from your hosting documentation. The TXT record is always needed.',
  'admin.domains.checks.none': 'Checked every day; the first check is within a day.',
  'admin.domains.checks.ok': 'Last checked {when}: the TXT record was found.',
  'admin.domains.checks.failing':
    'Last checked {when}: TXT record missing {n} day(s) in a row. After 3 days the verification is withdrawn and the platform hostname becomes primary again.',
  'admin.domains.done.unavailable':
    'DNS did not answer for {hostname}, so nothing was checked or changed. Try again in a few minutes.',
  'admin.domains.check': 'Check DNS',
  'admin.domains.makePrimary': 'Make primary',
  'admin.domains.remove': 'Remove',
  'admin.domains.removeQuestion':
    'The site stops answering on this hostname. You can add and verify the domain again later.',
  'admin.domains.removeConfirm': 'Yes, remove',
  'admin.domains.add.title': 'Add a domain',
  'admin.domains.add.hostname': 'Hostname',
  'admin.domains.add.hint': 'Only the hostname, without https:// or a path.',
  'admin.domains.add.placeholder': 'example.org',
  'admin.domains.kind.main': 'main domain, with www',
  'admin.domains.pair.redirects': '{from} redirects to {to}, the address of the site.',
  'admin.domains.pair.choose':
    'Both names are verified. Choose which one is the address of the site; the other then redirects to it.',
  'admin.domains.pair.later':
    'Set the records for both names. Once both are verified, you choose which one is the address of the site; the other then redirects to it.',
  'admin.domains.pair.useAs': 'Use as the address',
  'admin.domains.pair.removeQuestion':
    'Both names are removed, and the site can no longer be reached on them. You can add the domain again later.',
  'admin.domains.checkBoth': 'Check DNS for both',
  'admin.domains.dns.alias': 'ALIAS or ANAME record',
  'admin.domains.add.scope': 'What kind of domain is it?',
  'admin.domains.add.scope.main':
    "Your organisation's own domain, such as example.org: example.org and www.example.org are both added",
  'admin.domains.add.scope.sub':
    'A separate subdomain, such as campaign.example.org: only that name is added',
  'admin.domains.done.addedPair':
    'Domains {hostname} and www.{hostname} added. Set their DNS records, then check them.',
  'admin.domains.add.submit': 'Add domain',
  'admin.domains.done.added': 'Domain {hostname} added. Set its DNS records, then check them.',
  'admin.domains.done.verified': 'Domain {hostname} is verified.',
  'admin.domains.done.notVerified':
    'The TXT record for {hostname} was not found yet. A DNS change can take up to an hour to spread.',
  'admin.domains.found.txt': 'TXT records found: {values}',
  'admin.domains.found.noTxt': 'No TXT record at {name}.',
  'admin.domains.found.cname': 'CNAME points to {target}.',
  'admin.domains.found.cnameOk': 'CNAME points to the platform hostname.',
  'admin.domains.found.noCname':
    'No CNAME record (fine for an apex domain with A and AAAA records).',
  'admin.domains.done.primary':
    '{hostname} is now the primary hostname; the other hostnames redirect to it.',
  'admin.domains.done.removed': 'Domain {hostname} removed.',
  'admin.domains.error.invalid':
    'Give a hostname such as www.example.org: no port, no path, no IP address, and not a hostname of the platform itself.',
  'admin.domains.error.conflict': 'That hostname is already in use.',
  'admin.domains.error.notVerified': 'Verify the domain before making it primary.',
  'admin.domains.error.isPrimary': 'Make another hostname primary before removing this one.',
  'admin.domains.error.notFound': 'That domain no longer exists on this site. Reload the page.',
  'admin.domains.sending.title': 'Sending domain for newsletters',
  'admin.domains.sending.intro.installation':
    'Newsletters now go out from {sender}, the address of this installation. With a sending domain of your own they come from your own address, and you build your own name with mailbox providers.',
  'admin.domains.sending.intro.own': 'Newsletters go out from {sender}.',
  'admin.domains.sending.intro.none':
    'This site cannot send newsletters yet. That takes a sending domain of its own whose DNS records have been found.',
  'admin.domains.sending.add.title': 'Set up a sending domain',
  'admin.domains.sending.add.domain': 'Domain',
  'admin.domains.sending.add.hint':
    'The domain after the @ of the address your newsletters come from, such as example.org. You need access to the DNS of that domain.',
  'admin.domains.sending.add.submit': 'Set up',
  'admin.domains.sending.records.intro':
    'Add these records at the DNS provider of the domain, then check. It can take a few hours until a new record is found. If it is right, all you do is wait and check again.',
  'admin.domains.sending.purpose.dkim': 'DKIM, the signature on your mail',
  'admin.domains.sending.purpose.return_path': 'Return address, for mail that does not arrive',
  'admin.domains.sending.purpose.spf': 'SPF, who may send for the domain',
  'admin.domains.sending.purpose.dmarc': 'DMARC, what a mailbox does with forged mail',
  'admin.domains.sending.record.found': 'found',
  'admin.domains.sending.record.missing': 'not found yet',
  'admin.domains.sending.record.optional': 'recommended',
  'admin.domains.sending.checks.ok': 'Last checked {when}: every record was found.',
  'admin.domains.sending.checks.failing':
    'Last checked {when}: not every record was found ({n} times in a row). After three times newsletters no longer go out from this domain, until the records are back.',
  'admin.domains.sending.warmUp':
    'A new sending domain first builds trust with mailbox providers. For now at most {n} newsletters go out per 24 hours, doubling every day; a larger list is sent over several days.',
  'admin.domains.sending.warmUp.start':
    'This holds for the first ten days after your first newsletter.',
  'admin.domains.sending.warmUp.until': 'This holds until {date}.',
  'admin.domains.sending.ceiling':
    'At most {n} newsletters go out per 24 hours from this domain; a larger list is sent over several days. Whoever runs the platform can raise this number.',
  'admin.domains.sending.removeQuestion.installation':
    'Remove the sending domain? Newsletters then go out from the address of the installation again.',
  'admin.domains.sending.removeQuestion.required':
    'Remove the sending domain? This site can then send no newsletters.',
  'admin.domains.sending.done.added':
    '{hostname} is set up as the sending domain. Add the DNS records below, then check.',
  'admin.domains.sending.done.verified':
    'The sending domain {hostname} is verified. Newsletters now go out from this domain.',
  'admin.domains.sending.done.notVerified':
    'Not every DNS record of {hostname} was found yet. Below is what was found per record.',
  'admin.domains.sending.done.unavailable':
    'The mail provider did not answer. Nothing was changed; try again later.',
  'admin.domains.sending.done.removed': 'The sending domain {hostname} was removed.',
  'admin.domains.sending.error.taken': 'That domain is already in use as a sending domain.',
  'admin.domains.sending.error.exists':
    'This site already has a sending domain. Remove it first to set up another.',
  'admin.domains.sending.error.none': 'This site no longer has a sending domain. Reload the page.',
  'admin.domains.sending.error.changed':
    'The sending domain was changed during the check. Reload the page and check again.',
  'admin.domains.sending.error.unmanaged': 'This installation sets up no sending domains.',
  // Audit and status names of the sending domain, here beside its screen (admin.ts is full).
  'admin.audit.op.mailing.domain.add': 'Sending domain set up',
  'admin.audit.op.mailing.domain.verify': 'Sending domain checked',
  'admin.audit.op.mailing.domain.remove': 'Sending domain removed',
  'admin.status.kind.mailing.domain.reverify': 'Sending domain checks',
  'admin.status.task.mailing.domain.reverify': 'Sending domain check',
  'admin.locale.switch': 'Content language',
  'admin.locale.unknown': 'This site does not have that language.',
  'admin.locale.state.behind': 'translation is behind',
  'admin.locale.state.missing': 'no translation yet',
  'admin.locale.translate.title': 'No {locale} version yet',
  'admin.locale.translate.body':
    'Start from a copy of another language and translate it field by field, or start empty. The other languages stay as they are.',
  'admin.locale.translate.copy': 'Start from {locale}',
  'admin.locale.translate.empty': 'Start empty',
  'admin.locale.translate.assist':
    'With AI help you then translate each field from another language; such a translation stays marked until someone approves it.',
  'admin.site.export.title': 'Export',
  'admin.site.export.body':
    'Everything of this site in one archive, to keep or to move to another host.',
  'admin.site.export.link': 'Create an export',
  'admin.site.lead': 'What the site is called, how it looks, its AI assistance and what it uses.',
  'admin.site.general': 'General',
  'admin.site.general.name': 'Name',
  'admin.site.general.locales': 'Languages',
  'admin.site.general.defaultLocale': 'Default language',
  'admin.site.general.fixed': 'The name and languages of the site cannot be changed here yet.',
  'admin.site.unsaved': 'Unsaved changes',
  'admin.site.group.type': 'Typography and spacing',
  'admin.site.general.timeZone': 'Time zone',
  'admin.site.general.timeZone.hint':
    'The admin plans and shows times in this zone, unless someone chose their own under Preferences.',
  'admin.site.general.readMore': 'Read more under articles',
  'admin.site.general.readMore.hint':
    'Up to three other articles under each article: its own section first, then the newest of the site.',
  'admin.site.general.readMore.auto': 'Show',
  'admin.site.general.readMore.off': 'Switch off',
  'admin.site.general.save': 'Save time zone',
  'admin.site.ai.title': 'Use by AI',
  'admin.site.ai.label': 'What may AI services do with the published content?',
  'admin.site.ai.hint':
    'Search engines always keep finding the site. The choice is in robots.txt and in every page; it does not stop a service that ignores it.',
  'admin.site.ai.open': 'Everything: read, answer and train',
  'admin.site.ai.no-training': 'Read and answer, no training',
  'admin.site.ai.search-only': 'Search engines only',
  'admin.site.ai.save': 'Save AI choice',
  'admin.site.retention.title': 'Retention terms',
  'admin.site.retention.current':
    'This site keeps form submissions for {months}. Of readers’ sign-ins: {days}.',
  'admin.site.retention.months': 'Form submissions',
  'admin.site.retention.hint':
    'A shorter term deletes older submissions at the next daily run; they cannot be brought back.',
  'admin.site.retention.month.one': '{n} month',
  'admin.site.retention.month.other': '{n} months',
  'admin.site.retention.readers': 'Readers’ sign-ins',
  'admin.site.retention.readers.hint':
    'After this only the last sign-in is kept. A shorter term deletes older sign-ins at the next daily run.',
  'admin.site.retention.readers.none': 'only the last sign-in',
  'admin.site.retention.day.one': '{n} day',
  'admin.site.retention.day.other': '{n} days',
  'admin.site.retention.save': 'Save terms',
  'admin.site.analytics.title': 'Statistics',
  'admin.site.analytics.off': 'This site counts no visits.',
  'admin.site.analytics.on':
    'This site counts visits to published public pages, under the address {domain}.',
  'admin.site.analytics.visits': 'Count visits',
  'admin.site.analytics.visits.hint':
    'Counts how many people visit the published public pages, without cookies. You see the numbers under Visits on the dashboard. Switching it off stops the counting; what was counted is kept.',
  'admin.site.analytics.waiting':
    'Counting is on, but your host has not connected this site to the visit counter yet. Until then nothing is counted.',
  'admin.site.analytics.stopped':
    'Nothing is counted: {domain} is no longer a verified address of this site. Verify the domain again, or ask your host to connect the site under another address.',
  'admin.site.analytics.arrivals': 'Record how someone reached the page',
  'admin.site.analytics.arrivals.hint':
    'With a submission, signature or gift, only a kind is then kept: search engine, social network, other website, campaign link, own newsletter or direct. Never the address or the search term. You see numbers only, with the result of a campaign. If the site also measures visits, that kind goes to the visit counter with every visit. Whether your site needs consent for this is for you to assess. Switching it off stops recording; what is there still counts.',
  'admin.site.analytics.save': 'Save statistics',
  'admin.site.integrations.title': 'Integrations',
  'admin.site.integrations.off':
    'Nothing from other services loads on this site. Switch on a video player or a tag manager below; each one loads only after the visitor chooses so.',
  'admin.site.integrations.on':
    'Switched on: {names}. Each loads only after the visitor chooses so.',
  'admin.site.integrations.embed': 'Play {name} videos in the page',
  'admin.site.integrations.embed.hint':
    'The player loads from {hosts} only after the visitor clicks the video. Off, or without JavaScript, the video is a link to {name}.',
  'admin.site.integrations.gtm.warning':
    'Tags in your container can read everything on the page and send it to their makers. With a tag manager this site no longer keeps its promise of no cookies and no visitor profiles; the tags in your container decide what visitors share. It never runs on pages with a form or a campaign card.',
  'admin.site.integrations.gtm.enable': 'Load Google Tag Manager after consent',
  'admin.site.integrations.gtm.hint':
    'Loads from {hosts}, only after the visitor agrees to the category below. Switching it off keeps the values here.',
  'admin.site.integrations.gtm.container': 'Container ID',
  'admin.site.integrations.gtm.container.hint': 'As shown in Tag Manager, such as GTM-ABC123.',
  'admin.site.integrations.gtm.category': 'Waits for consent to',
  'admin.site.integrations.consent.analytics': 'Statistics',
  'admin.site.integrations.consent.marketing': 'Marketing',
  'admin.site.integrations.gtm.vendors': 'Services the tags may reach',
  'admin.site.integrations.gtm.vendors.hint':
    'The browser refuses a tag for any service not ticked here.',
  'admin.site.integrations.save': 'Save integrations',
} as const;
