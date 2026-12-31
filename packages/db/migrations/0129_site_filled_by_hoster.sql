-- 0129: a site that a hoster's own software filled, with a key for that one site (0128), has first
-- steps too, and their moments need the row of `site_starter` (0119, 0123). `hoster` says that the
-- pages are not one of our packs, and such a site has no topic of ours.
--
-- What is an example on it needs no column: that follows from who sent each revision. The row is
-- made when the first moment is kept, by mycel_app, which may insert here already. Nobody gains a
-- right, and no row that is there changes.
--
-- Rejected: a topic that means nothing (`other` picks words and colours the site never had), and a
-- row at the moment a key is issued (a key can also be for a font on a site of years old).
alter table site_starter drop constraint site_starter_pack_check;
alter table site_starter alter column topic drop not null;
alter table site_starter
  add constraint site_starter_pack_check check (pack in ('campaign', 'hoster')),
  add constraint site_starter_topic check ((pack = 'hoster') = (topic is null));
