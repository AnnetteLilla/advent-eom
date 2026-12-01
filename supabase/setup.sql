-- Adventi kalendárium – Supabase beállítás
-- Futtasd le egyszer: Supabase Dashboard → SQL Editor → New query → Run.

-- 1) Felhasználók: név, e-mail, az Adatkezelési Tájékoztató elfogadásának ideje és verziója
create table if not exists public.advent_users (
  id                  uuid primary key references auth.users (id) on delete cascade,
  name                text        not null default '',
  email               text        not null,
  privacy_accepted_at timestamptz not null default now(),
  privacy_version     text,
  created_at          timestamptz not null default now()
);

alter table public.advent_users enable row level security;

-- Mindenki csak a saját sorát láthatja (a böngészőből). Írni csak a trigger ír.
drop policy if exists "advent_users: sajat sor olvasasa" on public.advent_users;
create policy "advent_users: sajat sor olvasasa"
  on public.advent_users for select
  to authenticated
  using ((select auth.uid()) = id);

-- 2) Új regisztrációkor a név és a hozzájárulás a belépő link kérésekor megadott adatokból kerül be
create or replace function public.handle_new_advent_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.advent_users (id, name, email, privacy_accepted_at, privacy_version)
  values (
    new.id,
    coalesce(left(new.raw_user_meta_data ->> 'name', 100), ''),
    new.email,
    coalesce((new.raw_user_meta_data ->> 'privacy_accepted_at')::timestamptz, now()),
    new.raw_user_meta_data ->> 'privacy_version'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_advent on auth.users;
create trigger on_auth_user_created_advent
  after insert on auth.users
  for each row execute function public.handle_new_advent_user();

-- 3) A Storage bucket maradhat privát: a fájlokat a Vercel szerver a service_role kulccsal,
--    rövid lejáratú linkkel adja ki, így a bucketre nem kell külön policy.
