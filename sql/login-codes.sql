-- =====================================================================
--  NEO MESSAGE — sign-in codes for game phones
--
--  A player who is signed in on their own browser makes a code, types it
--  into the phone in Minecraft, and is signed in there without ever
--  entering their password. That sign-in ends by itself after a few hours.
--
--  Needs schema.sql. Also deploy the game-login Edge Function
--  (supabase/functions/game-login) with "Verify JWT" switched off.
--  Safe to run more than once.
-- =====================================================================

-- Codes waiting to be used. Only the hash is kept.
create table if not exists public.login_codes (
  code_hash  text primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  expires_at timestamptz not null
);

-- Sign-ins that were made with a code, and when each one ends.
create table if not exists public.login_sessions (
  session_id uuid primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists login_sessions_user on public.login_sessions (user_id);

-- No policies: only the functions below can touch these.
alter table public.login_codes    enable row level security;
alter table public.login_sessions enable row level security;
revoke all on public.login_codes, public.login_sessions from anon, authenticated;

-- How long a code works for, and how long a code sign-in lasts.
-- Change a number here and run this file again.
create or replace function public.login_code_minutes() returns int
language sql immutable as $$ select 5 $$;

create or replace function public.login_session_hours() returns int
language sql immutable as $$ select 4 $$;

create or replace function public.login_hash(p_code text) returns text
language sql immutable as $$
  select encode(sha256(convert_to(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex')
$$;

-- The sign-in making this request.
create or replace function public.login_current_session() returns uuid
language sql stable as $$ select nullif(auth.jwt() ->> 'session_id', '')::uuid $$;

-- Ends every code sign-in that has run out, and tidies old rows.
create or replace function public.login_sessions_sweep() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from auth.sessions s using public.login_sessions l
   where s.id = l.session_id and l.expires_at <= now();
  delete from public.login_sessions where expires_at < now() - interval '7 days';
  delete from public.login_codes where expires_at <= now();
end;
$$;

-- A new code for the signed-in player. Replaces any earlier one.
create or replace function public.login_code_create()
returns table (code text, seconds int)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  raw   text;
  mins  int := public.login_code_minutes();
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  -- A game phone must not be able to keep itself signed in.
  if exists (select 1 from public.login_sessions l where l.session_id = public.login_current_session()) then
    raise exception 'Make codes from your own browser, not from a game phone.';
  end if;

  perform public.login_sessions_sweep();
  delete from public.login_codes c where c.user_id = auth.uid();

  raw := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  insert into public.login_codes (code_hash, user_id, expires_at)
  values (public.login_hash(raw), auth.uid(), now() + make_interval(mins => mins));

  return query select substr(raw, 1, 4) || '-' || substr(raw, 5, 4) || '-' || substr(raw, 9, 4), mins * 60;
end;
$$;

-- Uses up a code and says whose it was. For the Edge Function only.
create or replace function public.login_code_redeem(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare who uuid;
begin
  delete from public.login_codes c
   where c.code_hash = public.login_hash(p_code) and c.expires_at > now()
   returning c.user_id into who;
  return who;
end;
$$;

-- Starts the clock on a new code sign-in. For the Edge Function only.
create or replace function public.login_session_start(p_session uuid, p_user uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare ends timestamptz := now() + make_interval(hours => public.login_session_hours());
begin
  perform public.login_sessions_sweep();
  insert into public.login_sessions (session_id, user_id, expires_at)
  values (p_session, p_user, ends);
  return ends;
end;
$$;

-- Asked by every page: was this a code sign-in, and how long is left?
-- Ends it on the spot if the time is up. Null for an ordinary sign-in.
create or replace function public.login_session_status() returns jsonb
language plpgsql security definer set search_path = public as $$
declare ends timestamptz;
begin
  select l.expires_at into ends from public.login_sessions l
   where l.session_id = public.login_current_session() and l.user_id = auth.uid();
  if ends is null then return null; end if;
  if ends <= now() then perform public.login_sessions_sweep(); end if;
  return jsonb_build_object('seconds_left', greatest(0, floor(extract(epoch from ends - now()))::int));
end;
$$;

-- "Sign out my game phones": ends all of the caller's code sign-ins and
-- throws away any unused code. Returns how many phones were signed out.
create or replace function public.login_sessions_end() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  delete from public.login_codes c where c.user_id = auth.uid();
  update public.login_sessions l set expires_at = now()
   where l.user_id = auth.uid() and l.expires_at > now();
  get diagnostics n = row_count;
  perform public.login_sessions_sweep();
  return n;
end;
$$;

revoke all on function
  public.login_sessions_sweep(), public.login_code_create(), public.login_code_redeem(text),
  public.login_session_start(uuid, uuid), public.login_session_status(), public.login_sessions_end()
  from public, anon, authenticated;

grant execute on function
  public.login_code_create(), public.login_session_status(), public.login_sessions_end()
  to authenticated;

grant execute on function
  public.login_code_redeem(text), public.login_session_start(uuid, uuid)
  to service_role;

-- End expired sign-ins on time even if nobody opens the site.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('neo-end-code-sign-ins', '*/5 * * * *', 'select public.login_sessions_sweep()');
exception when others then
  raise notice 'Timed cleanup not set up (%). Expired sign-ins still end when a page checks or a new code is made.', sqlerrm;
end $$;

notify pgrst, 'reload schema';
