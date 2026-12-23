-- Access model: browsers never touch the database. Only FastAPI does, as the
-- least-privilege role bmt_api. Supabase's public API roles get nothing at all.

do $$ begin
  if not exists (select from pg_roles where rolname = 'bmt_api') then
    create role bmt_api nologin nobypassrls;   -- login is switched on later, see database/README.md
  end if;
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;

revoke all on all tables    in schema public from anon, authenticated, public;
revoke all on all sequences in schema public from anon, authenticated, public;
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

grant usage on schema public to bmt_api;
grant select, insert, update, delete on all tables in schema public to bmt_api;
grant usage on all sequences in schema public to bmt_api;

-- Row level security on every table, with a single policy for the API role.
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy api_full_access on public.%I for all to bmt_api using (true) with check (true)', t);
  end loop;
end $$;
