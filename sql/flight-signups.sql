-- =====================================================================
--  FLIGHT PORTAL — sign-ups
--  The GM lists dates and times for an event; players pick one.
--  Run once in the Supabase SQL Editor, after flight.sql. Safe to re-run.
--
--  A player holds one time per event and can change it. Each time has a
--  limit on how many players can take it (1 unless the GM sets more).
--  Players see which times are taken, but not who took them. The GM
--  sees names.
-- =====================================================================

create table if not exists public.flight_events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  details     text,
  created_at  timestamptz not null default now()
);

create table if not exists public.flight_slots (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.flight_events(id) on delete cascade,
  starts_at   timestamptz not null,
  capacity    int not null default 1 check (capacity >= 1),
  created_at  timestamptz not null default now()
);
create index if not exists flight_slots_event on public.flight_slots(event_id, starts_at);

create table if not exists public.flight_slot_picks (
  slot_id     uuid not null references public.flight_slots(id) on delete cascade,
  event_id    uuid not null references public.flight_events(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (slot_id, user_id),
  unique (event_id, user_id)
);

alter table public.flight_events     enable row level security;
alter table public.flight_slots      enable row level security;
alter table public.flight_slot_picks enable row level security;

drop policy if exists fev_read  on public.flight_events;
create policy fev_read on public.flight_events for select to authenticated using (true);
drop policy if exists fev_write on public.flight_events;
create policy fev_write on public.flight_events for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists fsl_read  on public.flight_slots;
create policy fsl_read on public.flight_slots for select to authenticated using (true);
drop policy if exists fsl_write on public.flight_slots;
create policy fsl_write on public.flight_slots for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- A player reads only their own picks; the GM reads all. Players change
-- picks only through the functions below.
drop policy if exists fsp_read  on public.flight_slot_picks;
create policy fsp_read on public.flight_slot_picks for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists fsp_write on public.flight_slot_picks;
create policy fsp_write on public.flight_slot_picks for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- How many players hold each time (so a full time can show as full).
create or replace function public.flight_slot_counts()
returns table (slot_id uuid, taken int)
language sql stable security definer set search_path = public as $$
  select slot_id, count(*)::int from public.flight_slot_picks group by slot_id;
$$;

-- Take a time. Replaces the player's earlier pick for the same event.
create or replace function public.flight_pick_slot(p_slot uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.flight_slots; n int;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into s from public.flight_slots where id = p_slot for update;
  if s.id is null then raise exception 'That time no longer exists.'; end if;
  if s.starts_at < now() then raise exception 'That time has passed.'; end if;
  if exists (select 1 from public.flight_slot_picks where slot_id = p_slot and user_id = auth.uid()) then
    return;
  end if;
  select count(*) into n from public.flight_slot_picks where slot_id = p_slot;
  if n >= s.capacity then raise exception 'That time is full.'; end if;
  delete from public.flight_slot_picks where event_id = s.event_id and user_id = auth.uid();
  insert into public.flight_slot_picks (slot_id, event_id, user_id) values (p_slot, s.event_id, auth.uid());
end $$;

create or replace function public.flight_unpick_slot(p_slot uuid)
returns void language sql security definer set search_path = public as $$
  delete from public.flight_slot_picks where slot_id = p_slot and user_id = auth.uid();
$$;

grant execute on function public.flight_slot_counts()        to authenticated;
grant execute on function public.flight_pick_slot(uuid)      to authenticated;
grant execute on function public.flight_unpick_slot(uuid)    to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.flight_slots;      exception when others then null; end;
  begin alter publication supabase_realtime add table public.flight_slot_picks; exception when others then null; end;
end $$;
