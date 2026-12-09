-- The watch page an editor selects per video and language (ADR 039 rule 6, MY-306 step 3): an
-- item id keyed by locale, beside the chapters and transcripts the record keys the same way, and
-- resolved on every read, so a later unpublish or restriction needs no cleanup here. No foreign
-- key: a selection that names a deleted item is ineligible, not an error. Ids only, no free text.
alter table managed_videos add column watch_pages jsonb not null default '{}';
