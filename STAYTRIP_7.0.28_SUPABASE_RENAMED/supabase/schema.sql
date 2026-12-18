-- StayTrip 7.0.28 · Supabase schema / RLS
-- Run once in Supabase Dashboard > SQL Editor after selecting the correct project.
-- Client apps use ONLY the Publishable key. Never expose service_role/secret keys.

begin;
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 5 and 160),
  description text not null default '',
  category text not null default 'other',
  deal_type text not null default 'long_rent',
  price numeric(14,2) not null default 0 check (price >= 0),
  currency text not null default 'USD',
  country_code text,
  country_name text,
  city text,
  area text,
  bedrooms integer not null default 0 check (bedrooms >= 0),
  area_sqm numeric(12,2) check (area_sqm is null or area_sqm >= 0),
  latitude double precision,
  longitude double precision,
  image_paths text[] not null default '{}',
  status text not null default 'pending' check (status in ('pending','approved','rejected','paused')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists listings_status_created_idx on public.listings(status, created_at desc);
create index if not exists listings_owner_idx on public.listings(owner_id);
create index if not exists listings_country_city_idx on public.listings(country_code, city);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  listing_id uuid references public.listings(id) on delete set null,
  reported_user_id uuid references auth.users(id) on delete set null,
  reason text not null check (reason in ('fake','scam','inappropriate','other')),
  details text not null default '',
  status text not null default 'open' check (status in ('open','reviewing','resolved','dismissed')),
  created_at timestamptz not null default now(),
  review_due_at timestamptz not null default (now() + interval '24 hours'),
  reviewed_at timestamptz,
  moderator_note text
);
create index if not exists reports_open_due_idx on public.reports(status, review_due_at) where status in ('open','reviewing');

create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(blocker_id, blocked_id),
  check(blocker_id <> blocked_id)
);

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles(id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name',''))
  on conflict (id) do nothing;
  return new;
end; $$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile after insert on auth.users
for each row execute procedure public.handle_new_user();

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
for each row execute procedure public.set_updated_at();
drop trigger if exists listings_set_updated_at on public.listings;
create trigger listings_set_updated_at before update on public.listings
for each row execute procedure public.set_updated_at();

alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.reports enable row level security;
alter table public.user_blocks enable row level security;

revoke all on public.profiles, public.listings, public.reports, public.user_blocks from anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, delete on public.listings to authenticated;
-- Owners may edit content fields but cannot approve their own listing or change owner/status.
grant update(title, description, category, deal_type, price, currency, country_code, country_name,
             city, area, bedrooms, area_sqm, latitude, longitude, image_paths)
on public.listings to authenticated;
grant select on public.listings to anon;
grant select, insert on public.reports to authenticated;
grant select, insert, delete on public.user_blocks to authenticated;

drop policy if exists "profile read own" on public.profiles;
create policy "profile read own" on public.profiles for select to authenticated using ((select auth.uid()) = id);
drop policy if exists "profile insert own" on public.profiles;
create policy "profile insert own" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
drop policy if exists "profile update own" on public.profiles;
create policy "profile update own" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

drop policy if exists "approved listings public read" on public.listings;
create policy "approved listings public read" on public.listings for select to anon, authenticated
using (status = 'approved' or (select auth.uid()) = owner_id);
drop policy if exists "owner creates pending listing" on public.listings;
create policy "owner creates pending listing" on public.listings for insert to authenticated
with check ((select auth.uid()) = owner_id and status = 'pending');
drop policy if exists "owner edits own listing" on public.listings;
create policy "owner edits own listing" on public.listings for update to authenticated
using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id and status in ('pending','approved','rejected','paused'));
drop policy if exists "owner deletes own listing" on public.listings;
create policy "owner deletes own listing" on public.listings for delete to authenticated
using ((select auth.uid()) = owner_id);

drop policy if exists "user creates report" on public.reports;
create policy "user creates report" on public.reports for insert to authenticated
with check ((select auth.uid()) = reporter_id);
drop policy if exists "reporter reads own reports" on public.reports;
create policy "reporter reads own reports" on public.reports for select to authenticated
using ((select auth.uid()) = reporter_id);

drop policy if exists "user reads own blocks" on public.user_blocks;
create policy "user reads own blocks" on public.user_blocks for select to authenticated
using ((select auth.uid()) = blocker_id);
drop policy if exists "user creates own blocks" on public.user_blocks;
create policy "user creates own blocks" on public.user_blocks for insert to authenticated
with check ((select auth.uid()) = blocker_id);
drop policy if exists "user removes own blocks" on public.user_blocks;
create policy "user removes own blocks" on public.user_blocks for delete to authenticated
using ((select auth.uid()) = blocker_id);

-- Public image bucket. Every uploaded object must live under <auth.uid()>/<filename>.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('listing-images','listing-images',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = excluded.public,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "listing images public read" on storage.objects;
create policy "listing images public read" on storage.objects for select to anon, authenticated
using (bucket_id = 'listing-images');
drop policy if exists "owner uploads listing images" on storage.objects;
create policy "owner uploads listing images" on storage.objects for insert to authenticated
with check (bucket_id = 'listing-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "owner updates listing images" on storage.objects;
create policy "owner updates listing images" on storage.objects for update to authenticated
using (bucket_id = 'listing-images' and (storage.foldername(name))[1] = (select auth.uid())::text)
with check (bucket_id = 'listing-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "owner deletes listing images" on storage.objects;
create policy "owner deletes listing images" on storage.objects for delete to authenticated
using (bucket_id = 'listing-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;

-- IMPORTANT:
-- 1) This schema secures only these Supabase tables/bucket. It does not migrate old SQLite data.
-- 2) Moderation status changes must be performed only by a trusted server/admin workflow;
--    do not grant client users UPDATE(status).
-- 3) Deploy supabase/functions/delete-account with SUPABASE_SERVICE_ROLE_KEY stored as an
--    Edge Function secret only. Never put that key in Expo, source control, or this SQL.
-- 4) Test signup/login, RLS as two users + anon, uploads, report inserts, and full deletion
--    with disposable accounts before production.
