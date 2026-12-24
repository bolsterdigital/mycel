// A team member's own page: account, preferences and which mails they get.

import type { UiKey } from '../en.js';

export const profile: Partial<Record<UiKey, string>> = {
  'admin.profile.preferences': 'Voorkeuren',
  'admin.profile.sites': 'Je sites',
  'admin.profile.account': 'Je account',
  'admin.profile.name': 'Naam',
  'admin.profile.email': 'E-mailadres',
  'admin.profile.dreamkit': 'Dreamkit-profiel wijzigen',
  'admin.profile.idp': 'Deze wijzig je bij je identiteitsprovider.',
  'admin.profile.noName': 'niet ingesteld',
  'admin.preferences.title': 'Profiel en voorkeuren',
  'admin.preferences.description':
    'Hoe het beheer je aanspreekt en tijden toont. Ze gelden op elke site waar je aan werkt.',
  'admin.preferences.language': 'Taal van het beheer',
  'admin.preferences.language.browser': 'Volg mijn browser',
  'admin.preferences.timeZone': 'Tijdzone',
  'admin.preferences.timeZone.site': 'De tijdzone van de site',
  'admin.preferences.timeZone.hint': 'Tijden worden in deze zone getoond en ingepland.',
  'admin.preferences.dateFormat': 'Datums',
  'admin.preferences.dateFormat.relative': 'Relatief waar het kan (gisteren, 3 uur geleden)',
  'admin.preferences.dateFormat.absolute': 'Altijd de volledige datum',
  'admin.preferences.mails': 'E-mail van {site}',
  'admin.preferences.mails.hint': 'Alleen voor jou en alleen voor deze site.',
  'admin.preferences.mails.milestone': 'Tussendoel of doel gehaald',
  'admin.preferences.mails.milestone.hint':
    'Binnen een uur, bij elke stap in het doel van een campagne.',
  'admin.preferences.mails.closing': 'Eindstand van een campagne',
  'admin.preferences.mails.closing.hint': 'De ochtend nadat een campagne is gesloten.',
  'admin.preferences.mails.month': 'Maandoverzicht',
  'admin.preferences.mails.month.hint':
    'Op de eerste van de maand: wat erbij kwam en wegging bij de campagnes, lijsten en giften die jij mag zien. Gebeurde er niets, dan komt er geen mail.',
  'admin.preferences.save': 'Voorkeuren opslaan',
  'admin.preferences.saved': 'Voorkeuren opgeslagen.',
  'admin.preferences.invalid': 'Kies een van de mogelijkheden uit de lijst.',
  'admin.preferences.back': 'Terug',
};
