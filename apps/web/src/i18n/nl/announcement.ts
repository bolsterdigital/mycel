// The announcement bar in the admin: its list, its form with the preview, what they say about when a
// bar shows, and the box and the button that belong to it on a page and a campaign.

export const announcement = {
  'admin.announcement.title': 'Balk bovenaan',
  'admin.announcement.info':
    'Een balk staat boven de kop van de site en leidt naar wat er nu speelt: een petitie, een evenement, een artikel. Er is er één tegelijk te zien: de balk die het laatst begon. Is die afgelopen, dan komt de vorige vanzelf terug.',
  'admin.announcement.new': 'Nieuwe balk',
  'admin.announcement.edit': 'Balk bewerken',
  'admin.announcement.empty': 'Nog geen balk',
  'admin.announcement.empty.body':
    'Zet op elke pagina in één regel wat er nu speelt. De balk verdwijnt vanzelf als het voorbij is.',

  'admin.announcement.column.text': 'Tekst',
  'admin.announcement.column.target': 'Leidt naar',
  'admin.announcement.column.period': 'Periode',
  'admin.announcement.column.state': 'Stand',
  'admin.announcement.trashed': 'In de prullenbak',
  'admin.announcement.untitled': 'Balk zonder tekst',

  'admin.announcement.state.draft': 'Concept',
  'admin.announcement.state.showing': 'Nu te zien',
  'admin.announcement.state.planned': 'Ingepland',
  'admin.announcement.state.takesOver': 'Neemt het over',
  'admin.announcement.state.aside': 'Even opzij',
  'admin.announcement.state.behind': 'Achter een andere balk',
  'admin.announcement.state.never': 'Komt niet in beeld',
  'admin.announcement.state.hidden': 'Doel niet zichtbaar',
  'admin.announcement.state.noText': 'Geen tekst in deze taal',
  'admin.announcement.state.over': 'Afgelopen',

  'admin.announcement.from': 'vanaf {at}, {end}',
  'admin.announcement.returns': '{end}, weer te zien vanaf {at}',
  'admin.announcement.opens': 'zodra de campagne opengaat',
  'admin.announcement.opens.until': 'zodra de campagne opengaat, {end}',
  'admin.announcement.until': 'tot {at}',
  'admin.announcement.until.petition': 'tot {at}, als de petitie sluit',
  'admin.announcement.until.signup': 'tot {at}, als de inschrijving sluit',
  'admin.announcement.until.fundraiser': 'tot {at}, als de inzameling sluit',
  'admin.announcement.until.event': 'tot {at}, als het evenement begint',
  'admin.announcement.until.other': 'tot {at}, dan neemt een andere balk het over',
  'admin.announcement.while': 'zonder eind',
  'admin.announcement.while.petition': 'zolang de petitie loopt',
  'admin.announcement.while.signup': 'zolang de inschrijving loopt',
  'admin.announcement.while.fundraiser': 'zolang de inzameling loopt',
  'admin.announcement.while.event': 'tot het evenement begint',
  'admin.announcement.ended.petition': 'de petitie is gesloten',
  'admin.announcement.ended.signup': 'de inschrijving is gesloten',
  'admin.announcement.ended.fundraiser': 'de inzameling is gesloten',
  'admin.announcement.ended.event': 'het evenement is begonnen',

  'admin.announcement.preview': 'Voorbeeld',
  'admin.announcement.preview.wide': 'Op een breed scherm',
  'admin.announcement.preview.phone': 'Op een telefoon',
  'admin.announcement.preview.choose':
    'Kies waar de balk heen leidt, dan staat hier hoe hij eruitziet.',

  'admin.announcement.field.target': 'Waar leidt de balk heen?',
  'admin.announcement.field.words': 'Wat staat erop?',
  'admin.announcement.field.words.in': 'Wat staat erop, in het {language}?',
  'admin.announcement.field.label': 'Label',
  'admin.announcement.field.label.hint': 'Eén of twee woorden vooraan, hooguit {n} tekens.',
  'admin.announcement.field.text': 'Tekst',
  'admin.announcement.field.text.hint':
    'Hooguit {n} tekens. Boven de {long} wordt de balk op een telefoon hoog.',
  'admin.announcement.field.action': 'Actiewoorden',
  'admin.announcement.field.action.hint':
    'Wat iemand gaat doen, zoals “Teken mee”. Hooguit {n} tekens.',
  'admin.announcement.field.period': 'Wanneer is hij te zien?',
  'admin.announcement.field.begin': 'Begin',
  'admin.announcement.field.end': 'Eind',

  'admin.announcement.default.words': 'Standaard bij {what}: “{words}”',
  'admin.announcement.default.words.none': 'Standaard: woorden die passen bij wat je kiest',
  'admin.announcement.default.what.petition': 'een petitie',
  'admin.announcement.default.what.signup': 'een inschrijfactie',
  'admin.announcement.default.what.fundraiser': 'een inzameling',
  'admin.announcement.default.what.event': 'een evenement',
  'admin.announcement.default.what.article': 'een artikel',
  'admin.announcement.default.what.page': 'een pagina',
  'admin.announcement.default.what.url': 'een adres',
  'admin.announcement.default.text.title': 'Standaard: de titel, “{text}”',
  'admin.announcement.default.text.featured': 'Standaard: de titel in overzichten, “{text}”',
  'admin.announcement.default.text.none': 'Standaard: de titel van wat je kiest',
  'admin.announcement.default.text.hidden':
    'Standaard: de titel, zodra die gepubliceerd is in het {language}',
  'admin.announcement.default.text.url':
    'Een adres heeft geen titel om over te nemen, dus vul hier een tekst in',
  'admin.announcement.default.begin': 'Standaard: zodra je hem op de site zet',
  'admin.announcement.default.end': 'Standaard: {end}',
  'admin.announcement.default.end.days': 'Standaard: {n} dagen na het begin, {at}',
  'admin.announcement.default.end.none':
    'Standaard: tot de campagne sluit of het evenement begint, en anders {n} dagen',

  'admin.announcement.when.now': 'Te zien zodra je hem op de site zet, {end}.',
  'admin.announcement.when.on': 'Nu te zien, {end}.',
  'admin.announcement.when.from': 'Te zien vanaf {at}, {end}.',
  'admin.announcement.when.again': 'Daarna weer vanaf {at}.',
  'admin.announcement.when.opens': 'Te zien zodra de campagne opengaat.',

  'admin.announcement.others': 'Op de site staat nu “{text}”, {end}.',
  'admin.announcement.others.aside': 'Die gaat opzij voor deze balk.',
  'admin.announcement.others.asideUntil':
    'Die gaat opzij voor deze balk en is weer te zien vanaf {again}.',
  'admin.announcement.others.later': 'Die gaat opzij vanaf {at}.',
  'admin.announcement.others.laterUntil':
    'Die gaat opzij vanaf {at} en is weer te zien vanaf {again}.',

  'admin.announcement.never.hidden':
    'Nog niet te zien: waar de balk heen leidt is niet gepubliceerd in het {language}.',
  'admin.announcement.never.noText':
    'Nog niet te zien: een adres heeft geen titel om over te nemen. Vul een tekst in.',
  'admin.announcement.never.over': 'Zo is de balk niet te zien: het eind is al geweest.',
  'admin.announcement.never.ended': 'Afgelopen: {why}.',
  'admin.announcement.never.late':
    'Zo is de balk nooit te zien: het begin ligt niet vóór het eind.',
  'admin.announcement.never.late.petition':
    'Zo is de balk nooit te zien: de petitie is dan al gesloten.',
  'admin.announcement.never.late.signup':
    'Zo is de balk nooit te zien: de inschrijving is dan al gesloten.',
  'admin.announcement.never.late.fundraiser':
    'Zo is de balk nooit te zien: de inzameling is dan al gesloten.',
  'admin.announcement.never.late.event':
    'Zo is de balk nooit te zien: het evenement is dan al begonnen.',
  'admin.announcement.never.behind':
    'Zo komt de balk niet in beeld: een andere balk gaat voor en loopt langer door.',

  'admin.announcement.publish': 'Zet op de site',
  'admin.announcement.draft': 'Opslaan als concept',
  'admin.announcement.save': 'Opslaan',
  'admin.announcement.unpublish': 'Haal van de site',
  'admin.announcement.delete': 'Verwijderen',
  'admin.announcement.delete.question':
    'Deze balk definitief verwijderen? Waar hij heen leidt blijft gewoon bestaan.',
  'admin.announcement.delete.confirm': 'Ja, verwijderen',

  'admin.announcement.done.draft': 'Opgeslagen als concept. De balk staat nog niet op de site.',
  'admin.announcement.done.saved': 'Opgeslagen.',
  'admin.announcement.done.on': 'De balk is aangezet. In de lijst staat wanneer hij te zien is.',
  'admin.announcement.done.off': 'De balk is van de site gehaald en is nu weer een concept.',
  'admin.announcement.done.deleted': 'De balk is verwijderd.',

  'admin.announcement.error.notOn': 'De balk staat nog niet op de site. {reason}',
  'admin.announcement.error.conflict':
    'Iemand anders heeft deze balk net gewijzigd. Hieronder staat wat nu is opgeslagen.',
  'admin.announcement.error.gone': 'Deze balk bestaat niet meer.',
  'admin.announcement.error.target': 'Kies waar de balk heen leidt.',
  'admin.announcement.error.begin': 'Vul het begin in als datum met tijd.',
  'admin.announcement.error.end': 'Vul het eind in als datum met tijd.',
  'admin.announcement.error.endBeforeBegin':
    'Het eind ligt niet na het begin. Kies een later eind of een eerder begin.',
  'admin.announcement.error.endRequired':
    'Kies wanneer de balk eindigt: er is geen campagne of evenement meer om te volgen.',
  'admin.announcement.error.text': 'Vul een tekst in: een adres heeft geen titel om over te nemen.',
  'admin.announcement.error.over': 'Het eind is al geweest. Kies een later eind.',

  'admin.campaign.action.announce': 'Maak een balk',
  'admin.content.edit.siteParts': 'Balk bovenaan en pre-footer',
  'admin.content.field.noAnnouncement': 'Geen balk op deze pagina',
  'admin.content.field.noAnnouncementHint':
    'De balk met wat er nu speelt blijft weg van deze pagina. Handig bij een stuk waar niets tussen moet komen.',
};
