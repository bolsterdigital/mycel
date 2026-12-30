// The announcement bar in the admin: its list, its form with the preview, what they say about when a
// bar shows, and the box and the button that belong to it on a page and a campaign.

export const announcement = {
  'admin.announcement.title': 'Announcement bar',
  'admin.announcement.info':
    'A bar stands above the header of the site and leads to what is going on now: a petition, an event, an article. One shows at a time: the bar that began last. When it is over, the one before it comes back by itself.',
  'admin.announcement.new': 'New bar',
  'admin.announcement.edit': 'Edit bar',
  'admin.announcement.empty': 'No bar yet',
  'admin.announcement.empty.body':
    'Say on every page, in one line, what is going on now. The bar goes away by itself when it is over.',

  'admin.announcement.column.text': 'Text',
  'admin.announcement.column.target': 'Leads to',
  'admin.announcement.column.period': 'Period',
  'admin.announcement.column.state': 'Status',
  'admin.announcement.trashed': 'In the trash',
  'admin.announcement.untitled': 'Bar without a text',

  'admin.announcement.state.draft': 'Draft',
  'admin.announcement.state.showing': 'Showing now',
  'admin.announcement.state.planned': 'Planned',
  'admin.announcement.state.takesOver': 'Takes over',
  'admin.announcement.state.aside': 'Aside for now',
  'admin.announcement.state.behind': 'Behind another bar',
  'admin.announcement.state.never': 'Will not show',
  'admin.announcement.state.hidden': 'Target not visible',
  'admin.announcement.state.noText': 'No text in this language',
  'admin.announcement.state.over': 'Over',

  'admin.announcement.from': 'from {at}, {end}',
  'admin.announcement.returns': '{end}, showing again from {at}',
  'admin.announcement.opens': 'once the campaign opens',
  'admin.announcement.opens.until': 'once the campaign opens, {end}',
  'admin.announcement.until': 'until {at}',
  'admin.announcement.until.petition': 'until {at}, when the petition closes',
  'admin.announcement.until.signup': 'until {at}, when the signup closes',
  'admin.announcement.until.fundraiser': 'until {at}, when the fundraiser closes',
  'admin.announcement.until.event': 'until {at}, when the event starts',
  'admin.announcement.until.other': 'until {at}, when another bar takes over',
  'admin.announcement.while': 'without an end',
  'admin.announcement.while.petition': 'while the petition is open',
  'admin.announcement.while.signup': 'while the signup is open',
  'admin.announcement.while.fundraiser': 'while the fundraiser is open',
  'admin.announcement.while.event': 'until the event starts',
  'admin.announcement.ended.petition': 'the petition is closed',
  'admin.announcement.ended.signup': 'the signup is closed',
  'admin.announcement.ended.fundraiser': 'the fundraiser is closed',
  'admin.announcement.ended.event': 'the event has started',

  'admin.announcement.preview': 'Preview',
  'admin.announcement.preview.wide': 'On a wide screen',
  'admin.announcement.preview.phone': 'On a phone',
  'admin.announcement.preview.choose': 'Choose where the bar leads, and it shows here.',

  'admin.announcement.field.target': 'Where does the bar lead?',
  'admin.announcement.field.words': 'What does it say?',
  'admin.announcement.field.words.in': 'What does it say, in {language}?',
  'admin.announcement.field.label': 'Label',
  'admin.announcement.field.label.hint': 'One or two words in front, at most {n} characters.',
  'admin.announcement.field.text': 'Text',
  'admin.announcement.field.text.hint':
    'At most {n} characters. Over {long} the bar gets tall on a phone.',
  'admin.announcement.field.action': 'Action words',
  'admin.announcement.field.action.hint':
    'What someone will do, such as “Add your name”. At most {n} characters.',
  'admin.announcement.field.period': 'When does it show?',
  'admin.announcement.field.begin': 'Begins',
  'admin.announcement.field.end': 'Ends',

  'admin.announcement.default.words': 'Default for {what}: “{words}”',
  'admin.announcement.default.words.none': 'Default: words that fit what you choose',
  'admin.announcement.default.what.petition': 'a petition',
  'admin.announcement.default.what.signup': 'a signup',
  'admin.announcement.default.what.fundraiser': 'a fundraiser',
  'admin.announcement.default.what.event': 'an event',
  'admin.announcement.default.what.article': 'an article',
  'admin.announcement.default.what.page': 'a page',
  'admin.announcement.default.what.url': 'an address',
  'admin.announcement.default.text.title': 'Default: the title, “{text}”',
  'admin.announcement.default.text.featured': 'Default: the title in listings, “{text}”',
  'admin.announcement.default.text.none': 'Default: the title of what you choose',
  'admin.announcement.default.text.hidden':
    'Default: the title, once it is published in {language}',
  'admin.announcement.default.text.url':
    'An address has no title to take over, so enter a text here',
  'admin.announcement.default.begin': 'Default: as soon as you put it on the site',
  'admin.announcement.default.end': 'Default: {end}',
  'admin.announcement.default.end.days': 'Default: {n} days after it begins, {at}',
  'admin.announcement.default.end.none':
    'Default: until the campaign closes or the event starts, and otherwise {n} days',

  'admin.announcement.when.now': 'Shows as soon as you put it on the site, {end}.',
  'admin.announcement.when.on': 'Showing now, {end}.',
  'admin.announcement.when.from': 'Shows from {at}, {end}.',
  'admin.announcement.when.again': 'After that again from {at}.',
  'admin.announcement.when.opens': 'Shows once the campaign opens.',

  'admin.announcement.others': 'The site now shows “{text}”, {end}.',
  'admin.announcement.others.aside': 'It steps aside for this bar.',
  'admin.announcement.others.asideUntil':
    'It steps aside for this bar and shows again from {again}.',
  'admin.announcement.others.later': 'It steps aside from {at}.',
  'admin.announcement.others.laterUntil': 'It steps aside from {at} and shows again from {again}.',

  'admin.announcement.never.hidden':
    'Not visible yet: what the bar leads to is not published in {language}.',
  'admin.announcement.never.noText':
    'Not visible yet: an address has no title to take over. Enter a text.',
  'admin.announcement.never.over': 'The bar will not show like this: its end has passed.',
  'admin.announcement.never.ended': 'Over: {why}.',
  'admin.announcement.never.late':
    'The bar will never show like this: it does not begin before its end.',
  'admin.announcement.never.late.petition':
    'The bar will never show like this: the petition is closed by then.',
  'admin.announcement.never.late.signup':
    'The bar will never show like this: the signup is closed by then.',
  'admin.announcement.never.late.fundraiser':
    'The bar will never show like this: the fundraiser is closed by then.',
  'admin.announcement.never.late.event':
    'The bar will never show like this: the event has started by then.',
  'admin.announcement.never.behind':
    'The bar will not show like this: another bar goes first and runs longer.',

  'admin.announcement.publish': 'Put on the site',
  'admin.announcement.draft': 'Save as draft',
  'admin.announcement.save': 'Save',
  'admin.announcement.unpublish': 'Take off the site',
  'admin.announcement.delete': 'Delete',
  'admin.announcement.delete.question': 'Delete this bar for good? What it leads to stays.',
  'admin.announcement.delete.confirm': 'Yes, delete',

  'admin.announcement.done.draft': 'Saved as a draft. The bar is not on the site yet.',
  'admin.announcement.done.saved': 'Saved.',
  'admin.announcement.done.on': 'The bar is on. The list says when it shows.',
  'admin.announcement.done.off': 'The bar is off the site and is a draft again.',
  'admin.announcement.done.deleted': 'The bar is deleted.',

  'admin.announcement.error.notOn': 'The bar is not on the site yet. {reason}',
  'admin.announcement.error.conflict':
    'Someone else has just changed this bar. Below is what is saved now.',
  'admin.announcement.error.gone': 'This bar no longer exists.',
  'admin.announcement.error.target': 'Choose where the bar leads.',
  'admin.announcement.error.begin': 'Enter the begin as a date with a time.',
  'admin.announcement.error.end': 'Enter the end as a date with a time.',
  'admin.announcement.error.endBeforeBegin':
    'The end is not after the begin. Choose a later end or an earlier begin.',
  'admin.announcement.error.endRequired':
    'Choose when the bar ends: there is no campaign or event left to follow.',
  'admin.announcement.error.text': 'Enter a text: an address has no title to take over.',
  'admin.announcement.error.over': 'The end has passed. Choose a later end.',

  'admin.campaign.action.announce': 'Make a bar',
  'admin.content.edit.siteParts': 'Announcement bar and pre-footer',
  'admin.content.field.noAnnouncement': 'No announcement bar on this page',
  'admin.content.field.noAnnouncementHint':
    'The bar with what is going on now stays off this page. Useful for a story that nothing should interrupt.',
};
