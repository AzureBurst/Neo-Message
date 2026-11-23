-- =====================================================================
--  NEO MESSAGE — City feed + Browser pages
--  Run once in the Supabase SQL Editor (after schema.sql, story-clock.sql
--  and categories.sql). Safe to run again.
--
--   web_pages   The in-world web pages you build in the page editor.
--               Players can open a page once it is live; drafts are yours.
--   city_feed   News stories and ads in the swipe-left city feed. Each can
--               go to everyone or to chosen players / groups, and can wait
--               until the story clock reaches a set in-story time.
--   city_days   The weather and city alert for each in-story day.
--   web_media   A storage bucket for page and feed pictures (GM uploads).
-- =====================================================================


-- ---------------------------------------------------------------------
--  The story clock, on the server. Scheduled cards use it, so a player
--  can't see a card early by poking the database.
-- ---------------------------------------------------------------------

create or replace function public.story_now()
returns timestamptz
language sql stable security definer
set search_path = public
as $$
  select coalesce(
    (select case when coalesce((value->>'frozen')::boolean, false)
                  and nullif(value->>'at', '') is not null
                 then (value->>'at')::timestamptz end
       from public.app_settings where key = 'story_clock'),
    now());
$$;
grant execute on function public.story_now() to authenticated;

-- The signed-in player's group (account category).
create or replace function public.my_category()
returns uuid
language sql stable security definer
set search_path = public
as $$
  select category_id from public.profiles where id = auth.uid();
$$;
grant execute on function public.my_category() to authenticated;


-- ---------------------------------------------------------------------
--  1. WEB PAGES
-- ---------------------------------------------------------------------

create table if not exists public.web_pages (
  id         uuid primary key default gen_random_uuid(),
  -- e.g. juniversity.edu  or  juniversity.edu/admissions
  address    text not null unique
             check (address ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+(/[a-z0-9._~-]+)*$'),
  title      text not null default '' check (char_length(title) <= 120),
  doc        jsonb not null default '{}'::jsonb,
  status     text not null default 'draft' check (status in ('draft', 'live')),
  listed     boolean not null default true,     -- shown in the Browser's directory
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

alter table public.web_pages enable row level security;

drop policy if exists web_pages_read on public.web_pages;
create policy web_pages_read on public.web_pages
  for select to authenticated
  using (status = 'live' or public.is_admin());

drop policy if exists web_pages_write on public.web_pages;
create policy web_pages_write on public.web_pages
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());


-- ---------------------------------------------------------------------
--  2. CITY FEED
-- ---------------------------------------------------------------------

create table if not exists public.city_feed (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null default 'story' check (kind in ('story', 'ad')),
  source       text not null default '' check (char_length(source) <= 80),   -- outlet or sponsor
  title        text not null default '' check (char_length(title) <= 200),
  blurb        text not null default '' check (char_length(blurb) <= 2000),
  image_url    text,
  link         text,                    -- a page address, or an https:// link
  cta          text not null default '' check (char_length(cta) <= 40),      -- ad button
  look         text not null default 'paper',
  target_users uuid[] not null default '{}',
  target_cats  uuid[] not null default '{}',
  publish_at   timestamptz,             -- in-story moment it appears; null = straight away
  story_at     timestamptz,             -- in-story time printed on the card
  pinned       boolean not null default false,
  status       text not null default 'live' check (status in ('draft', 'live')),
  created_at   timestamptz not null default now()
);

create index if not exists city_feed_order on public.city_feed (pinned desc, story_at desc);

alter table public.city_feed enable row level security;

drop policy if exists city_feed_read on public.city_feed;
create policy city_feed_read on public.city_feed
  for select to authenticated
  using (
    public.is_admin()
    or (
      status = 'live'
      and (publish_at is null or publish_at <= public.story_now())
      and (
        (cardinality(target_users) = 0 and cardinality(target_cats) = 0)
        or auth.uid() = any (target_users)
        or public.my_category() = any (target_cats)
      )
    )
  );

drop policy if exists city_feed_write on public.city_feed;
create policy city_feed_write on public.city_feed
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- New cards show up live in an open feed.
alter table public.city_feed replica identity full;
do $$
begin
  begin
    alter publication supabase_realtime add table public.city_feed;
  exception when duplicate_object or undefined_object then null;
  end;
end $$;


-- ---------------------------------------------------------------------
--  3. CITY DAYS (weather + alert tiles)
-- ---------------------------------------------------------------------

create table if not exists public.city_days (
  day         date primary key,                  -- in-story date
  weather     text not null default 'cloudy',
  temp        int,
  hi          int,
  lo          int,
  rain        int check (rain between 0 and 100),
  iso         int check (iso between 0 and 999), -- Iso index (like an air quality number)
  sunrise     text,                              -- '7:07 AM'
  sunset      text,
  forecast    text not null default '' check (char_length(forecast) <= 200),
  alert_level text not null default '' check (alert_level in ('', 'info', 'warn', 'danger')),
  alert_title text not null default '' check (char_length(alert_title) <= 120),
  alert_body  text not null default '' check (char_length(alert_body) <= 600),
  updated_at  timestamptz not null default now()
);

alter table public.city_days enable row level security;

drop policy if exists city_days_read on public.city_days;
create policy city_days_read on public.city_days
  for select to authenticated using (true);

drop policy if exists city_days_write on public.city_days;
create policy city_days_write on public.city_days
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

alter table public.city_days replica identity full;
do $$
begin
  begin
    alter publication supabase_realtime add table public.city_days;
  exception when duplicate_object or undefined_object then null;
  end;
end $$;

-- The city's name on the weather tile.
insert into public.app_settings (key, value)
values ('city_feed', '{"city": "Neo City"}'::jsonb)
on conflict (key) do nothing;


-- ---------------------------------------------------------------------
--  4. PICTURES
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('web_media', 'web_media', true)
on conflict (id) do nothing;

drop policy if exists web_media_write on storage.objects;
create policy web_media_write on storage.objects
  for insert to authenticated
  with check (bucket_id = 'web_media' and public.is_admin());

drop policy if exists web_media_delete on storage.objects;
create policy web_media_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'web_media' and public.is_admin());
