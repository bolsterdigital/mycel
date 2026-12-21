-- A consent scope has a stable archive address in each locale, independent of the editable
-- page. Keep the reservation after the page is removed; an edition's address must survive it.
create table mail_archives (
  tenant_id uuid not null references tenants(id),
  list text not null check (list ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  locale text not null,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  page_id uuid,
  primary key (tenant_id, list, locale),
  unique (tenant_id, slug)
);
alter table mail_archives enable row level security;
alter table mail_archives force row level security;
create policy tenant_isolation on mail_archives to mycel_app
  using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id());
grant select, insert, update (page_id) on mail_archives to mycel_app;

-- Keep existing web editions reachable, including editions whose list has no signup form.
-- Existing pages are held; only a newly created list gets an automatic draft archive.
-- The migration runs under the same tenant-local role as regular archive creation.
do $$
declare
  t record;
  scope record;
  lang text;
  stem text;
  address text;
  n integer;
begin
  for t in select id, locales from tenants order by id loop
    perform set_config('app.tenant_id', t.id::text, true);
    set local role mycel_app;
    for scope in
      select distinct definition->>'list' as list from forms where definition->>'kind' = 'signup'
      union
      select distinct r.document#>>'{delivery,email,listId}' as list
      from content_items i join content_revisions r on r.item_id = i.id
      where i.profile = 'edition' and r.document#>>'{delivery,email,listId}' <> ''
      order by list
    loop
      foreach lang in array t.locales loop
        stem := case when split_part(lang, '-', 1) = 'nl' then 'nieuwsbrief' else 'newsletter' end;
        address := stem;
        n := 1;
        while exists (select 1 from mail_archives where slug = address)
           or exists (select 1 from content_items where type = 'page' and slug = address and deleted_at is null)
           or exists (select 1 from content_redirects where type = 'page' and slug = address)
        loop
          n := n + 1;
          address := stem || '-' || n;
        end loop;
        insert into mail_archives (tenant_id, list, locale, slug)
          values (t.id, scope.list, lang, address);
      end loop;
    end loop;
    reset role;
  end loop;
  perform set_config('app.tenant_id', '', true);
end $$;
