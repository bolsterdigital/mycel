-- The consent to show a first name on the site (ADR 049), on the submission it was given with:
-- `{ "field": ..., "nameField": ..., "formVersion": ... }`, or null without one. Null holds for
-- every existing row, since no form could ask for it. Core decides when it is written; the check
-- keeps out anything but those three texts, so no name fits in it by accident.
--
-- `mycel_app` may clear it (a withdrawal). Erasure and retention delete the whole submission.
--
-- Rejected: a copy on the participation and the payment of the act, as `arrival` has (0109): a
-- payment outlives an erasure, and a withdrawal would have three places to clear.
alter table form_submissions add column name_consent jsonb
  check (
    jsonb_typeof(name_consent) = 'object'
    and name_consent ?& array['field', 'nameField', 'formVersion']
    and name_consent - array['field', 'nameField', 'formVersion'] = '{}'::jsonb
  );

grant update (name_consent) on form_submissions to mycel_app;
