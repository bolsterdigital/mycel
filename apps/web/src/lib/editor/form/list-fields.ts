// The fields of the edit form that hold more than one choice: posted once per ticked box, read as a
// list. One list for both readers, the save (`valuesFromForm`) and what was ticked before the screen
// started (`earlyInput`). With a list each, the second missed the dossiers and the tiers, and a box
// ticked early unticked all the others.
// Rejected: reading it off the controls (two boxes of one name): an unavailable dossier posts as a
// hidden field, and a list of one box would come back as a single value.
export const LIST_FIELDS: ReadonlySet<string> = new Set([
  'locales',
  'authorIds',
  'tierIds',
  'dossierIds',
  'alsoSectionIds',
]);
