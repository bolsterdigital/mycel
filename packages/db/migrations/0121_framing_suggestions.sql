-- 0121: a suggestion may be a crop (ADR 021), and a site consents to the processor that looks at
-- its images apart from the one that reads its texts. The consent is three columns that are set
-- and cleared together; a site that has none is not looked at. No row changes: a crop names its
-- place (`hero`, `featured`) in `block_id`, and its value is the crop alone, never a face.
-- Rejected: a table of consents per processor kind (there are two, and both belong to one screen),
-- and reading the consent for texts as consent for images.
alter table assist_settings
  add column vision_provider text,
  add column vision_consented_by uuid,
  add column vision_consented_at timestamptz,
  add constraint assist_settings_vision_consent
    check ((vision_provider is null) = (vision_consented_at is null));

alter table assist_suggestions
  drop constraint assist_suggestions_task_check,
  add constraint assist_suggestions_task_check
    check (task in ('alt', 'translate', 'lead', 'headline', 'section', 'framing'));
