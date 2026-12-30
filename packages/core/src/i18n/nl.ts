// Dutch domain catalog. `Partial` on purpose: a missing key falls back to English instead of
// breaking a build, and a test lists what is missing.

import type { Messages } from './en.js';

export const nl: Partial<Messages> = {
  'forms.default.petitionThanks': 'Bedankt! Controleer je mailbox en bevestig je handtekening.',
  'forms.default.signupThanks': 'Bedankt! Controleer je mailbox en bevestig je inschrijving.',
  'forms.default.petitionSubmit': 'Teken de petitie',
  'forms.default.signupSubmit': 'Aanmelden',
  'forms.default.rsvpSubmit': 'Aanmelden',
  'forms.default.submit': 'Versturen',
  'forms.default.thankYou': 'Bedankt',
  'forms.default.email': 'E-mailadres',
  'forms.default.consent': 'Aanmelden voor nieuws',
  'forms.amount.other': 'Ander bedrag (€)',
  'forms.amount.customChoice': 'Anders',
  'forms.default.donationSubmit': 'Doneer',
  'forms.default.membershipSubmit': 'Word lid',
  'forms.default.donationThanks': 'Dank je wel voor je gift.',
  'forms.default.donationAmount': 'Bedrag',
  'forms.donation.description': 'Donatie',
  'forms.donation.description.month': 'Maandelijkse donatie',
  'forms.donation.description.year': 'Jaarlijkse donatie',
  'forms.membership.description.month': 'Lidmaatschap {tier}, per maand',
  'forms.membership.description.year': 'Lidmaatschap {tier}, per jaar',
  'forms.amount.interval': 'Hoe vaak?',
  'forms.amount.interval.once': 'Eenmalig',
  'forms.amount.interval.month': 'Maandelijks',
  'forms.amount.interval.year': 'Jaarlijks',
  'forms.membership.legend': 'Lidmaatschap {tier}',
  'forms.membership.price.month': '{amount} per maand',
  'forms.membership.price.year': '{amount} per jaar',
  'forms.error.donation-amount': 'Kies een bedrag tussen € 1 en € 50.000.',
  'assist.error.ai-not-entitled': 'AI-hulp is niet beschikbaar voor deze site.',
  'assist.error.ai-disabled': 'Een beheerder moet AI-hulp eerst aanzetten.',
  'assist.error.consent-required': 'Toestemming voor de ingestelde verwerker is nodig.',
  'assist.error.restricted-content': 'AI-hulp voor afgeschermde inhoud staat uit.',
  'assist.error.limit-reached': 'De limiet voor AI-hulp is bereikt. Probeer het later opnieuw.',
  'assist.error.framing-image': 'Op deze plek staat geen afbeelding om uit te snijden.',
  'assist.error.framing-whole':
    'Deze layout toont de hele afbeelding, dus er valt niets uit te snijden.',
  'assist.error.framing-restricted':
    'Een uitsnede wordt alleen voorgesteld voor een openbare afbeelding op een openbare pagina.',
  'assist.error.framing-value': 'Neem de voorgestelde uitsnede over, of stel er zelf een in.',
  'assist.error.stale': 'De bron is gewijzigd. Vraag een nieuwe suggestie aan.',
  'assist.error.not-ready': 'Deze suggestie is niet meer beschikbaar.',
  'assist.error.unavailable': 'Er is geen AI-verwerker beschikbaar.',
  'assist.error.locale': 'Deze taal hoort niet bij het item.',
  'assist.error.image': 'Kies een afbeelding die niet decoratief is.',
  'assist.error.article': 'Een lead voorstellen kan alleen bij een artikel.',
  'assist.error.lead-source': 'Kies een tot drie tekstblokken met tekst in deze taal.',
  'assist.error.lead-too-long': 'De gekozen tekst is langer dan 3.000 tekens. Kies minder blokken.',
  'assist.error.lead-value': 'Vul een lead van hoogstens 1.000 tekens in.',
  'assist.error.headline-source':
    'Schrijf eerst een lead in deze taal; de kop wordt daarop gebaseerd.',
  'assist.error.headline-value': 'Vul een kop van hoogstens 200 tekens in.',
  'assist.error.section-source':
    'Schrijf eerst een lead van 50 tot 1.000 tekens in deze taal; de rubriek wordt daaruit gekozen.',
  'assist.error.section-candidates':
    'Een voorstel vraagt twee tot twintig rubrieken met een naam in deze taal. Kies de rubriek zelf.',
  'assist.error.section-value': 'Neem de voorgestelde rubriek over, of kies zelf een andere.',
  'forms.error.inactive': 'Dit veld is niet actief voor je antwoorden.',
  'forms.error.value': 'Vul een geldige waarde in voor dit veld.',
  'forms.error.version': 'Dit formulier is gewijzigd. Herlaad de pagina en probeer opnieuw.',
  'forms.conditional.help':
    'Sommige velden hangen af van je antwoorden. Laat velden die niet van toepassing zijn leeg; we controleren ze bij het verzenden.',
  'forms.error.required': 'Dit veld is verplicht.',
  'forms.error.email.invalid': 'Vul een e-mailadres in zoals naam@voorbeeld.nl.',
  'forms.error.url':
    'Vul een webadres in dat begint met https:// of http://, zoals https://voorbeeld.nl.',
  'forms.error.consent.required': 'Vink het vakje aan om te bevestigen dat je je wilt aanmelden.',
  'forms.error.unknown-field': 'Dit veld hoort niet bij het formulier.',
  'forms.rejected.unavailable':
    'Inschrijven is tijdelijk niet beschikbaar. Probeer het later opnieuw.',
  'forms.rejected.too-fast':
    'Dat ging erg snel. Controleer je gegevens en verstuur het formulier opnieuw.',
  'forms.rejected.closed': 'Deze site neemt op dit moment geen nieuwe inschrijvingen aan.',
  'forms.rejected.campaign-closed': 'Deze campagne neemt op dit moment geen deelname aan.',
  'forms.rejected.rate-limited': 'Te veel pogingen in korte tijd. Probeer het later opnieuw.',
  'forms.mail.template.missing': 'Het gekozen mailsjabloon bestaat niet meer.',
  'forms.mail.field.missing': 'Het sjabloon verwijst naar een veld dat niet meer bestaat.',
  'forms.mail.copy.invalid': 'Het uiteindelijke bericht is leeg of te lang.',
  'forms.mail.publish.forbidden': 'Publicatierechten zijn nodig om formuliermail te activeren.',
  'forms.mail.condition.invalid':
    'De mailvoorwaarde verwijst naar een ongeldig veld of ongeldige waarde.',
  'forms.mail.version.conflict':
    'De mailinstellingen zijn gewijzigd. Laad ze opnieuw voordat je opslaat.',
  'forms.mail.preview.invalid': 'Verbeter de voorbeeldwaarden voordat je het voorbeeld bekijkt.',
  'forms.mail.recipient-limited':
    'De maillimiet voor deze ontvanger is bereikt. Probeer het later opnieuw.',
  'mail.form.confirmation.subject': 'Bevestig je inschrijving',
  'mail.form.confirmation.text': 'Bevestig je inschrijving via de link hieronder.',
  'mail.form.notification.subject': 'Nieuwe formulierinzending',
  'mail.form.notification.text': 'Er is een nieuwe formulierinzending ontvangen.',
  'mail.form.receipt.subject': 'We hebben je bericht ontvangen',
  'mail.form.receipt.text': 'Dank je wel. Je bericht is ontvangen.',
  'mail.confirm.subject': 'Bevestig je inschrijving bij {tenant}',
  'mail.confirm.heading': 'Bevestig je inschrijving',
  'mail.confirm.intro':
    'Bedankt voor je inschrijving op de nieuwsbrief van {tenant}. Bevestig je inschrijving met de link hieronder. Doe je dat niet, dan ontvang je geen nieuwsbrief.',
  'mail.confirm.button': 'Inschrijving bevestigen',
  'mail.confirm.participation.subject': 'Bevestig je deelname bij {tenant}',
  'mail.confirm.participation.heading': 'Bevestig je deelname',
  'mail.confirm.participation.intro':
    'Bedankt voor je deelname aan de campagne van {tenant}. Bevestig je e-mailadres met de link hieronder; pas dan telt je deelname mee. Je schrijft je hiermee niet in voor een nieuwsbrief.',
  'mail.confirm.participation.button': 'Deelname bevestigen',
  'mail.confirm.fallback': 'Werkt de knop niet? Kopieer deze link naar je browser:',
  'mail.confirm.ignore': 'Heb je je niet zelf ingeschreven? Dan kun je deze mail negeren.',
  'mail.signin.subject': 'Je inloglink voor {tenant}',
  'mail.signin.heading': 'Inloggen bij {tenant}',
  'mail.signin.intro':
    'Je hebt gevraagd om in te loggen bij {tenant}. Gebruik de link hieronder om op dit apparaat in te loggen.',
  'mail.signin.button': 'Inloggen',
  'mail.signin.expires': 'De link werkt één keer en 15 minuten lang.',
  'mail.signin.ignore': 'Heb je hier niet om gevraagd? Dan kun je deze mail negeren.',
  'mail.invite.subject': 'Je bent uitgenodigd voor {tenant}',
  'mail.invite.heading': 'Werk mee aan {tenant}',
  'mail.invite.intro.by':
    '{inviter} heeft je uitgenodigd om mee te werken aan {tenant}, als {role}.',
  'mail.invite.intro': 'Je bent uitgenodigd om mee te werken aan {tenant}, als {role}.',
  'mail.invite.login':
    'Log in met dit e-mailadres ({email}). Je hebt geen apart wachtwoord voor deze site nodig.',
  'mail.invite.button': 'Naar het beheer',
  'mail.invite.ignore':
    'Verwachtte je deze uitnodiging niet? Dan kun je deze mail negeren; zonder in te loggen gebeurt er niets.',
  'mail.invite.role.author': 'auteur',
  'mail.invite.role.editor': 'redacteur',
  'mail.invite.role.admin': 'beheerder',
  'mail.invite.role.custom': 'teamlid met eigen rechten',
  'operators.invite.used': 'Deze persoon is al ingelogd; de uitnodiging is gebruikt.',
  'operators.invite.resendLimited':
    'Er ging vandaag al een uitnodiging naar dit adres. Probeer het morgen opnieuw.',
  'mail.closing.subject': 'Eindstand: {title}',
  'mail.result.untitled': 'je campagne',
  'mail.closing.intro.petition': 'Deze petitie op {tenant} is gesloten. Dit was de stand op {day}:',
  'mail.closing.intro.signup':
    'Deze inschrijfactie op {tenant} is gesloten. Dit was de stand op {day}:',
  'mail.closing.intro.fundraiser':
    'Deze fondsenwerving op {tenant} is gesloten. Dit was de stand op {day}:',
  'mail.result.total.petition.one': '{n} handtekening',
  'mail.result.total.petition.other': '{n} handtekeningen',
  'mail.result.total.signup.one': '{n} aanmelding',
  'mail.result.total.signup.other': '{n} aanmeldingen',
  'mail.result.total.fundraiser.one': '{amount} opgehaald met {n} gift',
  'mail.result.total.fundraiser.other': '{amount} opgehaald met {n} giften',
  'mail.result.goal': '{percent} van het doel van {target}',
  'mail.closing.returned': '{amount} is terugbetaald; dat is er al af',
  'mail.closing.period': 'Van {from} tot en met {until}',
  'mail.closing.period.day': 'Binnengekomen op {day}',
  'mail.closing.best.day': 'Beste dag: {n} op {when}',
  'mail.closing.best.week': 'Beste week: {n} in {when}',
  'mail.closing.best.month': 'Beste maand: {n} in {when}',
  'mail.result.bars.day': 'Per dag. De hoogste staaf is {n}.',
  'mail.result.bars.week': 'Per week. De hoogste staaf is {n}.',
  'mail.result.bars.month': 'Per maand. De hoogste staaf is {n}.',
  'mail.result.button': 'Bekijk het resultaat',
  'mail.result.why':
    'Je krijgt deze mail omdat je aan {tenant} werkt. Uitzetten kan in je profiel:',
  'mail.milestone.subject.step': 'Tussendoel van {step} gehaald: {title}',
  'mail.milestone.subject.goal': 'Doel van {step} gehaald: {title}',
  'mail.milestone.intro.step':
    'Deze campagne op {tenant} heeft het tussendoel van {step} gehaald. Dit was de stand op {day}:',
  'mail.milestone.intro.goal':
    'Deze campagne op {tenant} heeft het doel van {step} gehaald. Dit was de stand op {day}:',
  'mail.milestone.next.step': 'Volgende tussendoel: {step}',
  'mail.milestone.next.goal': 'Volgende stap: het doel zelf',
  'mail.month.subject': '{tenant} in {month}: wat erbij kwam en wegging',
  'mail.month.title': 'Maandoverzicht {month}',
  'mail.month.intro':
    'Dit kwam er in {month} op {tenant} bij en dit ging weg. De totalen zijn van {day}.',
  'mail.month.campaigns': 'Campagnes',
  'mail.month.campaign': '{counted} ({total} in totaal)',
  'mail.month.lists': 'Maillijsten',
  'mail.month.list': '{list}: {joined} erbij, {left} weg (nu {members} leden)',
  'mail.month.money': 'Giften en lidmaatschappen',
  'mail.month.received.one': '{amount} ontvangen met {n} betaling',
  'mail.month.received.other': '{amount} ontvangen met {n} betalingen',
  'mail.month.returned': '{amount} terugbetaald',
  'mail.month.withCampaigns': 'Giften aan campagnes zijn hierin meegeteld',
  'mail.month.donations':
    'Vaste giften: {started} begonnen, {stopped} gestopt (nu {running} actief)',
  'mail.month.memberships':
    'Lidmaatschappen: {started} begonnen, {stopped} gestopt (nu {running} actief)',
  'mail.month.button': 'Open het dashboard',
  'mail.giving.per.month': 'per maand',
  'mail.giving.per.year': 'per jaar',
  'mail.giving.button': 'Beheer je gift',
  'mail.giving.expires': 'Deze link werkt 7 dagen. Daarna vraag je een nieuwe aan via {url}.',
  'mail.giving.link.subject': 'Beheer je gift aan {tenant}',
  'mail.giving.link.intro':
    'Je hebt gevraagd om een link naar je gift aan {tenant}. Via de knop hieronder zie je je gift en kun je het bedrag wijzigen, pauzeren of stoppen.',
  'mail.giving.started.subject': 'Bedankt voor je gift aan {tenant}',
  'mail.giving.started.intro':
    'Dank je wel! Vanaf nu geef je {amount} {per} aan {tenant}. Via de knop hieronder wijzig je het bedrag, pauzeer je of stop je je gift wanneer je wilt.',
  'mail.giving.failed.subject': 'Je gift aan {tenant} kon niet worden afgeschreven',
  'mail.giving.failed.intro': 'Het afschrijven van je gift van {amount} {per} is niet gelukt.',
  'mail.giving.failed.retry':
    'We proberen het opnieuw op {date}. Wil je je gift wijzigen of stoppen? Gebruik dan de knop hieronder.',
  'mail.giving.failed.later':
    'We proberen het later opnieuw. Wil je je gift wijzigen of stoppen? Gebruik dan de knop hieronder.',
  'mail.giving.ended.subject': 'Je gift aan {tenant} is beëindigd',
  'mail.giving.ended.intro':
    'We hebben een paar keer geprobeerd je gift van {amount} {per} af te schrijven, zonder succes. Daarom hebben we je gift beëindigd: er wordt niets meer afgeschreven.',
  'mail.giving.again': 'Wil je opnieuw geven? Dat kan altijd op de website van {tenant}.',
  'mail.giving.paused.subject': 'Je gift aan {tenant} is gepauzeerd',
  'mail.giving.paused.intro':
    '{tenant} heeft je gift gepauzeerd. Er wordt pas weer geïncasseerd als de gift wordt hervat.',
  'mail.giving.resumed.subject': 'Je gift aan {tenant} is hervat',
  'mail.giving.resumed.intro': '{tenant} heeft je gift van {amount} {per} hervat.',
  'mail.giving.amount.subject': 'Je gift aan {tenant} is gewijzigd',
  'mail.giving.amount.intro':
    '{tenant} heeft je gift gewijzigd naar {amount} {per}. Dit bedrag geldt vanaf de volgende incasso.',
  'mail.giving.retry.subject': 'Een nieuwe incassopoging voor je gift aan {tenant}',
  'mail.giving.retry.intro':
    '{tenant} heeft de volgende incassopoging voor je gift van {amount} {per} vervroegd.',
  'mail.giving.cancelled.subject': 'Je gift aan {tenant} is gestopt',
  'mail.giving.cancelled.intro':
    'Je gift van {amount} {per} is gestopt. Er wordt niets meer afgeschreven.',
  'mail.giving.thanks': 'Dank je wel voor je steun.',
  'mail.membership.button': 'Beheer je lidmaatschap',
  'mail.membership.started.subject': 'Welkom als lid van {tenant}',
  'mail.membership.started.intro':
    'Dank je wel! Je bent nu lid van {tenant} voor {amount} {per}. Met de knop hieronder bekijk je je lidmaatschap of zeg je het op wanneer je wilt.',
  'mail.membership.failed.subject': 'Je lidmaatschap van {tenant} kon niet worden betaald',
  'mail.membership.failed.intro':
    'Het afschrijven van je contributie van {amount} {per} is niet gelukt.',
  'mail.membership.ended.subject': 'Je lidmaatschap van {tenant} is beëindigd',
  'mail.membership.ended.intro':
    'We hebben een paar keer geprobeerd je contributie van {amount} {per} af te schrijven, zonder succes. Daarom hebben we je lidmaatschap beëindigd: er wordt niets meer afgeschreven.',
  'mail.membership.again': 'Wil je opnieuw lid worden? Dat kan altijd op de website van {tenant}.',
  'mail.membership.cancelled.subject': 'Je lidmaatschap van {tenant} is opgezegd',
  'mail.membership.cancelled.intro':
    'Je lidmaatschap van {amount} {per} is gestopt. Er wordt niets meer afgeschreven.',
  'mail.membership.cancelled.until':
    'Je lidmaatschap van {amount} {per} is opgezegd. Er wordt niets meer afgeschreven, en je blijft lid tot {until}.',
  'mail.archive.slug': 'nieuwsbrief',
  'mail.archive.description':
    'Lees eerdere edities van de nieuwsbrief en ontvang nieuwe edities per e-mail.',
  'mail.archive.title': 'Nieuwsbrief',
  'mail.email.viewInBrowser': 'Bekijk deze e-mail in je browser',
  'mail.email.footer': 'Je ontvangt deze e-mail van {site}.',
  'mail.email.footnotes': 'Noten',
  'mail.email.unsubscribe': 'Afmelden voor deze nieuwsbrief',
  'mail.edition.test.subject': '[Test] {subject}',
  'mail.follow.subject': '{name}: {title}',
  'mail.follow.label': 'Nieuw in {name}',
  'mail.follow.label.episode': 'Nieuwe aflevering van {name}',
  'mail.follow.read': 'Lees het artikel',
  'mail.follow.watch': 'Bekijk de aflevering',
  'mail.follow.episode': 'Naar de aflevering',
  'mail.email.credit.photo': 'Foto: {name}',
  'mail.email.credit.illustration': 'Illustratie: {name}',
  'mail.email.credit.other': 'Beeld: {name}',
  'mail.email.callout.info': 'Informatie',
  'mail.email.callout.note': 'Opmerking',
  'mail.email.callout.warning': 'Waarschuwing',
  'mail.email.web.video': 'Bekijk de video: {title}',
  'mail.email.web.form': 'Vul het formulier in op de website',
  'mail.email.counter.petition': 'handtekeningen',
  'mail.email.counter.signup': 'aanmeldingen',
  'mail.email.counter.fundraiser': 'opgehaald',
  'mail.email.counter.count': '{count} {unit}',
  'mail.email.counter.goal': '{count} van {target} {unit}',
  'mail.email.web.campaign': 'Doe mee op de website',
  'mail.email.chart.view': 'Bekijk de grafiek',
  'mail.email.web.audio': 'Luister op de website: {title}',
  'mail.email.web.more': 'Bekijk dit onderdeel op de website',
  'theme.color.invalid': 'Vul een kleur in als # met zes hexadecimale tekens, zoals #1f4f8f.',
  'theme.value.out-of-range': 'Deze waarde valt buiten het toegestane bereik.',
  'theme.value.not-allowed': 'Deze waarde is geen van de keuzes.',
  'theme.key.unknown': 'Deze instelling hoort niet bij een thema.',
  'theme.contrast.too-low':
    'Het contrast is te laag: tekst, links of de focusmarkering zijn dan slecht te zien.',
  'theme.chart.contrast-too-low':
    'Deze grafiekkleur haalt geen 3:1 op de pagina, dus staven en lijnen zijn slecht te zien.',
  'theme.chart.indistinct':
    'Deze grafiekkleur is moeilijk te onderscheiden van een andere kleur van de grafiek, met gewoon kleurzicht of bij kleurenblindheid.',
  'theme.font.weight-unavailable':
    'De kopletter heeft geen variant in dit gewicht. Kies een ander gewicht of een andere letter.',
  'patterns.long-read.name': 'Longread',
  'patterns.long-read.description':
    'Een artikel met ruimte voor een lange tekst en een uitgelicht citaat.',
  'patterns.long-read.intro': 'Begin met de kern van het verhaal in twee of drie zinnen.',
  'patterns.long-read.body':
    'Schrijf hier het verhaal. Gebruik tussenkoppen om de lezer rust te geven.',
  'patterns.long-read.quote': 'Een zin uit het verhaal die de lezer verder laat lezen.',
  'patterns.long-read.quote-name': 'Naam van de spreker',
  'patterns.about.name': 'Over ons',
  'patterns.about.description':
    'Een brede pagina over jullie organisatie, met een kop naast elke tekst.',
  'patterns.about.why': 'Waarom we er zijn',
  'patterns.about.why-text':
    'Begin met het probleem dat jullie zagen en voor wie je dat wilt veranderen. Twee of drie zinnen zijn genoeg. Kies je er een beeld bij, dan staat de tekst links en het beeld rechts.',
  'patterns.about.what': 'Wat we doen',
  'patterns.about.what-text':
    'Noem de twee of drie dingen waar jullie de meeste tijd aan besteden, met een voorbeeld dat een bezoeker voor zich ziet. Laat plannen weg en link naar een pagina die meer vertelt.',
  'patterns.about.who': 'Wie we zijn',
  'patterns.about.who-text':
    'Vertel wie het werk doet: met hoeveel mensen, in dienst of als vrijwilliger, en sinds wanneer. Een foto van het team aan het werk zegt hier meer dan een groepsportret voor een muur.',
  'patterns.about.join': 'Doe mee',
  'patterns.about.join-text':
    'Sluit af met wat een lezer nu kan doen: langskomen, lid worden of een vraag stellen. Kies één ding en zet er een knop bij die er direct heen gaat, zodat niemand hoeft te zoeken.',
  'patterns.photo-story.name': 'Fotoverhaal',
  'patterns.photo-story.description': 'Een verhaal in foto’s, elk met een korte tekst.',
  'patterns.photo-story.intro': 'Leid het verhaal in: waar, wanneer en waarom deze foto’s.',
  'patterns.photo-story.between': 'Vertel wat deze foto laat zien dat de lezer anders niet ziet.',
  'forms.error.malformed':
    'Dit formulier kon niet worden verwerkt. Laad de pagina opnieuw en probeer het nog eens.',
  'forms.error.unavailable':
    'Er ging aan onze kant iets mis; je aanmelding is niet opgeslagen. Probeer het later opnieuw. Kenmerk: {requestId}',
};
