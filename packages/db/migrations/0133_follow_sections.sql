-- 0133 (ADR 010 rule 10 as refined 2027-01-01): an article in several sections is announced to the
-- followers of each, at one moment and to nobody twice.
--
-- * `mail_follow_announcements` (0097) holds one row per article and section. That an article has
--   one moment is no longer this key but the subscriber's: it holds the item's lock and stops when
--   any row names the article, so a section added later sends nothing.
-- * `mail_editions.except_list` (0126) becomes the lists whose confirmed members the delivery leaves
--   out: every list that was told in the same announcement before this one. Null for any other
--   edition, as before. Changing the type keeps what was sent: one list becomes a list of one.
--
-- Rejected: a second column beside `except_list` (two answers to who is left out), and a table of
-- who was told already (`mail_sends` is the one record of who was sent what, as in 0126).
alter table mail_follow_announcements
  drop constraint mail_follow_announcements_pkey,
  add primary key (tenant_id, item_id, section_id);

alter table mail_editions drop constraint mail_editions_except_list_check;
alter table mail_editions alter column except_list type text[]
  using case when except_list is not null then array[except_list] end;
alter table mail_editions add constraint mail_editions_except_list_check check (
  array_position(except_list, null) is null
  and array_to_string(except_list, ' ')
    ~ '^[a-z0-9][a-z0-9-]{0,62}( [a-z0-9][a-z0-9-]{0,62})*$'
);
