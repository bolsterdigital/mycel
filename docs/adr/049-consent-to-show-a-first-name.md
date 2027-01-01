# ADR 049 - A first name shows on the site only with a consent of its own

- **Status**: accepted
- **Date**: 2027-01-01
- **Builds on**: [ADR 023](023-configurable-forms-and-actions.md) rules 1 to 3 and 6 (fields, server authority, pinned definition, consent), [ADR 033](033-campaign-identity-and-participation.md) rules 3, 7 and 8 (the bound form, participation, the public projection), [ADR 045](045-announcement-bar.md) rule 13 (the count that moves), [ADR 032](032-erasure-and-explicit-readmission.md) (erasure of a submission)
- **Supersedes**: the last sentence of ADR 033 rule 8 where it says the public projection never exposes names. It now does so only under this ADR; the rest of the rule, and the ban on a participant list, stand.
- **Refines**: ADR 023 rule 6. A form may hold two kinds of consent, each at most once, and neither stands for the other.

## Context

The maintainer wants the announcement bar to be able to say "Miranda just signed" (2026-12-27): only the first name, and only after a box the visitor ticked. Until now a public page knows totals and acts without a person (ADR 033 rule 8, ADR 045 rule 13), and a form knows one consent: to receive the newsletter of its list. That consent cannot carry this one. It subscribes someone, it waits for a double opt-in and it travels to mail providers.

This ADR decides how the consent is asked, recorded, withdrawn and erased. Showing the name, what counts as a name, and hiding one are built after it, under rule 7.

## Decision

1. **The consent is a field type of its own, `name-consent`.** It is a box a visitor ticks. It names, in `nameFieldId`, the earlier `text` field that asks for the first name; a form without such a field cannot have it. A form has at most one. The existing type `consent` keeps its meaning: one per form, for the list.

2. **It is never ticked for the visitor and never demanded.** The definition refuses `required` and `requiredWhen` on it, and has no setting for a default. A public form shows it empty, and ticked only when the same visitor ticked it in a post that came back with an error. No condition of another field, mail or feed can read it, and no feed can map it: what someone may do on the site, and what is sent to others, does not depend on it.

3. **Only the form of a campaign asks it.** `form.update` refuses a definition with this field while no campaign is bound to the form, since nothing would ever show. When a form loses its campaign later, its submissions record nothing. The words are the site's own, with a proposal from the catalogue. A form with an amount says that the amount shows too.

4. **The submission holds the consent, in one place.** `form_submissions.name_consent` is null, or the two names of the fields and the fingerprint of the definition the visitor saw. `form.submit` writes it in the transaction that accepts the submission, when the box was ticked, the field was active, the name field has a value and a campaign accepted the submission. In every other case it stays null. The fingerprint is the proof of the words: the submission pins that definition whole (ADR 023 rule 3), so the text is there as it was read. `consentTextVersion` is not used: an editor types it, for the newsletter.

5. **The consent is the only thing that permits showing a name.** The ticked answer among the values says what the visitor did once; it permits nothing. Whoever reads a name for a public answer starts from a counted act (a participation that is confirmed and not withdrawn, or a paid payment) and from `name_consent` on its submission. A second submission by someone who already counts is not an act (ADR 033 rule 7) and therefore shows nothing.

6. **It ends with a withdrawal, an erasure or the submission's term.** Withdrawing a participation clears it in the same transaction. `form.name_consent.withdraw` clears it alone, for someone who wants to keep their signature or whose gift stands; it needs `supporters:write` and leaves an audit row. Signing again is a new submission with a new answer. An erasure and the retention term delete the submission and the consent with it; a payment that stays for the books holds no name and no consent. The consent is in the export of a person and in the export of a tenant, and an import takes it as exported.

7. **What may show is a first name beside one recent act, and nothing else.** No list of participants, no surname, no address, no link to a person, and nothing older than the quarter of an hour of ADR 045 rule 13. Without consent the site says "Someone". A public answer with a name must follow a withdrawal and an erasure within half a minute, may not be written to a log, and needs a way for the site to hide one name and to switch names off per campaign before the first name shows.

## Examples

- **Ticked.** Miranda signs a petition, fills in "First name" and ticks the box. The submission holds the consent. Once she has confirmed her address, her act may be shown with her name.
- **Not ticked.** Bram signs the same petition and fills in his name for the organisation. `name_consent` is null: the site says "Someone".
- **Ticked without a name.** The name field is optional and empty. Nothing is recorded, since there is nothing to show.
- **A gift.** Noor gives 25 euros and ticks "Show my first name and the amount". She asks for it to stop: `form.name_consent.withdraw` clears it, and the gift stays.

## Rejected alternatives

- **The newsletter consent for both**: one tick would mean two things, and neither would be a free choice.
- **A second field of type `consent` with a purpose**: everything that looks for the consent of the list finds a field by that type, in feeds, mail and confirmations. A missed place would subscribe someone who allowed a name.
- **A plain checkbox with a setting on the campaign**: nothing would then keep it optional, and no record would say what the visitor agreed to.
- **A copy on the participation and on the payment**, as the arrival has (ADR 044): an arrival is counted after the submission is gone, a name shows for fifteen minutes. A copy would be three places to clear and a payment that keeps a consent for years.
- **The name itself beside the consent**: a second copy of a personal detail the submission already holds.
- **An event in the supporter log**: the log travels to connectors and automations, and the consent concerns this site only.

## Consequences

- Migration 0134 adds the column with the right for `mycel_app` to change it. The table's row-level security, erasure and retention already cover it.
- ADR 045 rule 13 still holds as written until names are built: `campaign.live.get` gives no name today, and nothing on a site changes with this ADR.
- The admin offers the field only on a form that belongs to a campaign, with a choice of the field that asks for the first name. A submission's page says whether the consent stands.
