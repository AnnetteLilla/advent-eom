-- Marketing / hírlevél hozzájárulás
-- Futtasd le egyszer: Supabase Dashboard → SQL Editor → New query → Run.
-- (A setup.sql után; többször is lefuttatható.)

-- 1) Új oszlopok
alter table public.advent_users
  add column if not exists marketing_consent    boolean     not null default false,
  add column if not exists marketing_consent_at timestamptz;

-- 2) Új regisztrációnál a belépő link kérésekor megadott választás kerül be
create or replace function public.handle_new_advent_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta      jsonb       := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  consented boolean     := coalesce((meta ->> 'marketing_consent')::boolean, false);
  accepted  timestamptz := coalesce((meta ->> 'privacy_accepted_at')::timestamptz, now());
begin
  insert into public.advent_users
    (id, name, email, privacy_accepted_at, privacy_version, marketing_consent, marketing_consent_at)
  values (
    new.id,
    coalesce(left(meta ->> 'name', 100), ''),
    new.email,
    accepted,
    meta ->> 'privacy_version',
    consented,
    case when consented then accepted end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- 3) Visszatérő felhasználó utólag is hozzájárulhat (csak a saját sorához)
create or replace function public.set_marketing_consent()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.advent_users
     set marketing_consent = true,
         marketing_consent_at = now()
   where id = auth.uid()
     and not marketing_consent;
$$;

revoke execute on function public.set_marketing_consent() from public, anon;
grant  execute on function public.set_marketing_consent() to authenticated;

-- 4) Akik az SQL lefuttatása előtt regisztráltak, de már bepipálták: pótlás
update public.advent_users u
   set marketing_consent = true,
       marketing_consent_at = coalesce((a.raw_user_meta_data ->> 'privacy_accepted_at')::timestamptz, u.created_at)
  from auth.users a
 where a.id = u.id
   and not u.marketing_consent
   and coalesce((a.raw_user_meta_data ->> 'marketing_consent')::boolean, false);

-- Hírlevél-lista exportálása (Table Editor helyett SQL-lel):
--   select name, email, marketing_consent_at from public.advent_users
--    where marketing_consent order by marketing_consent_at;
