-- =====================================================================
--  MyTime: the hero transcript
--
--  1. Sheets gain a hero section (hero name, archetype, Style, Overdrive,
--     Awakening Flaw) and live state (Wounds, Fatigue, trackers,
--     Overdrive ready). `rev` counts edits to the build, so the Minecraft
--     server can tell which sheets changed.
--  2. GM-only details live in sw_gm, and the GM's numbers in sw_tiers.
--     Players can't read either. sw_tiers starts empty: fill it from
--     MyTime -> GM -> Tier numbers. Don't put the numbers in this repo.
--  3. Merit: one row per change. Players read their own. A private note
--     goes in sw_merit_notes.
--  4. Dice: rolls use the character's own Wild Die. Bennies are tracked in
--     game, so a reroll is now something the player asks the GM for.
--
--  Run after mytime.sql, dice-v2.sql, mytime-judge-shop.sql and
--  gm-notes-private.sql. Safe to run more than once. If you ever re-run
--  one of those, run this again after it.
-- =====================================================================

-- ---------------------------------------------------------------------
--  1. The sheet
-- ---------------------------------------------------------------------

-- hero: {hero_name, archetype, style, overdrive:{name,desc,cost}, flaw:{name,severity,desc}}
-- live: {overdrive:'ready'|'used', trackers:[{name,value,max}], scene_style, at, from}
-- power.abilities rows may also hold type, range, signature and weakness.
alter table public.sw_sheets add column if not exists hero jsonb not null default '{}';
alter table public.sw_sheets add column if not exists live jsonb not null default '{}';
alter table public.sw_sheets add column if not exists rev  int   not null default 1;

-- rev goes up when the build changes, not when Wounds or trackers do.
create or replace function public.sw_sheet_rev() returns trigger
language plpgsql set search_path = public as $$
declare skip text[] := array['live','bennies','wounds','fatigue','updated_at','rev'];
begin
  new.rev := old.rev + case when to_jsonb(new) - skip is distinct from to_jsonb(old) - skip then 1 else 0 end;
  return new;
end;
$$;
drop trigger if exists trg_sw_sheet_rev on public.sw_sheets;
create trigger trg_sw_sheet_rev before update on public.sw_sheets
  for each row execute function public.sw_sheet_rev();

-- GM: change part of the live state without touching the rest of it.
create or replace function public.sw_set_live(p_user uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare out_ jsonb;
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  update public.sw_sheets
     set live = live || coalesce(p_patch, '{}') || jsonb_build_object('at', now(), 'from', 'gm'), updated_at = now()
   where user_id = p_user returning live into out_;
  if out_ is null then raise exception 'That character has no sheet yet.'; end if;
  return out_;
end;
$$;
revoke all on function public.sw_set_live(uuid, jsonb) from public, anon;
grant execute on function public.sw_set_live(uuid, jsonb) to authenticated;


-- ---------------------------------------------------------------------
--  2. GM only
-- ---------------------------------------------------------------------

create table if not exists public.sw_tiers (
  tier           int primary key check (tier between 1 and 20),
  levels_base    int,
  levels_ceiling int,                 -- null = no ceiling
  max_ability    int,
  cap_die        int check (cap_die in (4,6,8,10,12)),
  cap_mod        int not null default 0,
  wild_die       int check (wild_die in (4,6,8,10,12)),
  overdrive      text                 -- the cost line suggested in the sheet editor
);
alter table public.sw_tiers enable row level security;
revoke all on public.sw_tiers from anon;
grant select, insert, update, delete on public.sw_tiers to authenticated;
drop policy if exists swt_gm on public.sw_tiers;
create policy swt_gm on public.sw_tiers for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

alter table public.sw_gm add column if not exists tier        int;
alter table public.sw_gm add column if not exists stage       text;
alter table public.sw_gm add column if not exists overcap     text;      -- the one trait allowed past the cap
alter table public.sw_gm add column if not exists flaw_levels int not null default 0;
alter table public.sw_gm add column if not exists training    int not null default 0;
alter table public.sw_gm add column if not exists crucible    boolean not null default false;
alter table public.sw_gm add column if not exists primed      boolean not null default false;
alter table public.sw_gm add column if not exists notoriety   int not null default 0;
alter table public.sw_gm add column if not exists wild_die    int;       -- null = follow the Tier
alter table public.sw_gm add column if not exists rev         int not null default 1;

create or replace function public.sw_gm_rev() returns trigger
language plpgsql set search_path = public as $$
declare skip text[] := array['notes','updated_at','rev'];
begin
  new.rev := old.rev + case when to_jsonb(new) - skip is distinct from to_jsonb(old) - skip then 1 else 0 end;
  return new;
end;
$$;
drop trigger if exists trg_sw_gm_rev on public.sw_gm;
create trigger trg_sw_gm_rev before update on public.sw_gm
  for each row execute function public.sw_gm_rev();


-- ---------------------------------------------------------------------
--  3. Merit
-- ---------------------------------------------------------------------

create table if not exists public.sw_merit (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  amount     int  not null check (amount <> 0 and amount between -100 and 100),
  reason     text not null check (length(btrim(reason)) between 1 and 200),
  source     text not null default 'gm' check (source in ('gm', 'neoroll', 'shop')),
  source_id  uuid unique,                    -- so a repeated sync can't add it twice
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists sw_merit_user on public.sw_merit (user_id, created_at desc);
create table if not exists public.sw_merit_notes (
  merit_id uuid primary key references public.sw_merit(id) on delete cascade,
  note     text not null
);
alter table public.sw_merit       enable row level security;
alter table public.sw_merit_notes enable row level security;
revoke all on public.sw_merit, public.sw_merit_notes from anon;
grant select, insert, update, delete on public.sw_merit, public.sw_merit_notes to authenticated;
drop policy if exists swm_read on public.sw_merit;
drop policy if exists swm_gm   on public.sw_merit;
drop policy if exists swmn_gm  on public.sw_merit_notes;
create policy swm_read on public.sw_merit for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy swm_gm on public.sw_merit for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy swmn_gm on public.sw_merit_notes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- GM: give or take Merit. The player sees the amount and the reason.
create or replace function public.sw_give_merit(p_user uuid, p_amount int, p_reason text, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare mid uuid;
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  insert into public.sw_merit (user_id, amount, reason) values (p_user, p_amount, btrim(p_reason)) returning id into mid;
  if btrim(coalesce(p_note, '')) <> '' then
    insert into public.sw_merit_notes (merit_id, note) values (mid, btrim(p_note));
  end if;
  if to_regprocedure('public.push_notification(uuid,text,text,text,text,text,uuid,text)') is not null then
    perform public.push_notification(p_user, 'mytime', 'sw_merit',
      case when p_amount > 0 then '+' else '−' end || abs(p_amount) || ' Merit', btrim(p_reason),
      'mytime.html#transcript', mid, null);
  end if;
  return mid;
end;
$$;
revoke all on function public.sw_give_merit(uuid, int, text, text) from public, anon;
grant execute on function public.sw_give_merit(uuid, int, text, text) to authenticated;


-- ---------------------------------------------------------------------
--  4. Dice
-- ---------------------------------------------------------------------

alter table public.sw_rolls add column if not exists wild_die     int not null default 6;
alter table public.sw_rolls add column if not exists reroll_state text;
alter table public.sw_rolls drop constraint if exists sw_rolls_reroll_state_check;
alter table public.sw_rolls add constraint sw_rolls_reroll_state_check
  check (reroll_state in ('asked', 'granted', 'declined', 'used'));

create or replace function public.sw_score(r public.sw_rolls) returns public.sw_rolls
language plpgsql immutable as $$
declare tt int; wt int;
begin
  tt := public.sw_sum(r.trait_rolls) + r.bonus + r.modifier + r.wound_mod;
  wt := case when r.wild_rolls is null then tt
             else public.sw_sum(r.wild_rolls) + r.bonus + r.modifier + r.wound_mod end;
  r.total := greatest(tt, wt);
  r.outcome := case when r.trait_rolls[1] = 1 and coalesce(r.wild_rolls[1], 1) = 1 and r.wild_rolls is not null then 'crit_fail'
                    when r.total >= 8 then 'raise' when r.total >= 4 then 'success' else 'fail' end;
  r.raises := case when r.outcome = 'crit_fail' then 0 else greatest(0, (r.total - 4) / 4) end;
  r.pending := r.trait_rolls[array_length(r.trait_rolls, 1)] = r.die and array_length(r.trait_rolls, 1) < 12
            or (r.wild_rolls is not null and r.wild_rolls[array_length(r.wild_rolls, 1)] = r.wild_die and array_length(r.wild_rolls, 1) < 12);
  return r;
end;
$$;

create or replace function public.sw_do_roll(
  p_user uuid, p_trait text, p_mod int, p_kind text, p_ctx uuid, p_req uuid,
  p_die int default null, p_prev public.sw_rolls default null, p_wounds boolean default true)
returns public.sw_rolls language plpgsql security definer set search_path = public as $$
declare
  s public.sw_sheets;
  key text := lower(trim(p_trait));
  die int := 4; bonus int := 0; lbl text := initcap(trim(p_trait));
  sk jsonb; wm int := 0; wd int; r public.sw_rolls;
begin
  select * into s from public.sw_sheets where user_id = p_user;
  if p_die is not null then
    die := p_die;
  elsif key in ('agility','smarts','spirit','strength','vigor') then
    die   := coalesce((s.attributes -> key ->> 'die')::int, 4);
    bonus := coalesce((s.attributes -> key ->> 'mod')::int, 0);
  else
    select x into sk from jsonb_array_elements(coalesce(s.skills, '[]')) x
     where lower(x->>'name') = key limit 1;
    if sk is not null then
      die := coalesce((sk->>'die')::int, 4); bonus := coalesce((sk->>'mod')::int, 0); lbl := sk->>'name';
    else
      die := 4; bonus := -2; lbl := lbl || ' (unskilled)';
    end if;
  end if;
  if die not in (4,6,8,10,12) then die := 4; end if;
  if p_wounds and s.user_id is not null then
    wm := -least(greatest(s.wounds, 0), 3) - least(greatest(s.fatigue, 0), 2);
  end if;

  -- Their own Wild Die: the GM's override, else their Tier's, else d6.
  select coalesce(g.wild_die, t.wild_die) into wd
    from public.sw_gm g left join public.sw_tiers t on t.tier = g.tier where g.user_id = p_user;
  if wd is null or wd not in (4,6,8,10,12) then wd := 6; end if;

  r.wild_die := wd;
  r.id := gen_random_uuid(); r.user_id := p_user; r.trait := key; r.label := lbl;
  r.die := die; r.bonus := bonus; r.modifier := p_mod; r.wound_mod := wm;
  r.trait_rolls := array[1 + floor(random() * die)::int];
  r.wild_rolls  := array[1 + floor(random() * wd)::int];     -- player characters are Wild Cards
  r.context_kind := p_kind; r.context_id := p_ctx; r.request_id := p_req;
  r.rerolled_from := p_prev.id; r.benny_spent := p_prev.id is not null;
  r.created_at := now();
  r := public.sw_score(r);
  r.best_total := r.total; r.best_outcome := r.outcome;
  insert into public.sw_rolls select r.* returning * into r;
  return r;
end;
$$;
revoke all on function public.sw_do_roll(uuid,text,int,text,uuid,uuid,int,public.sw_rolls,boolean) from public, anon, authenticated;

create or replace function public.sw_post_roll(r public.sw_rolls) returns void
language plpgsql security definer set search_path = public as $$
begin
  if r.context_kind = 'message' and r.context_id is not null then
    insert into public.messages (conversation_id, sender_id, body, kind, meta)
    values (r.context_id, r.user_id,
      '🎲 ' || r.label || ': ' || r.best_total || case when r.benny_spent then ' · reroll' else '' end,
      'roll', to_jsonb(r));
  end if;
end;
$$;

create or replace function public.sw_ace(p_roll uuid, p_which text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.sw_rolls; n int;
begin
  select * into r from public.sw_rolls where id = p_roll and user_id = auth.uid() for update;
  if r.id is null then raise exception 'That roll isn''t yours.'; end if;
  if not r.pending then raise exception 'That roll is already finished.'; end if;
  if p_which = 'wild' then
    if r.wild_rolls[array_length(r.wild_rolls, 1)] <> r.wild_die then raise exception 'The Wild Die didn''t ace.'; end if;
    r.wild_rolls := r.wild_rolls || (1 + floor(random() * r.wild_die)::int);
  else
    if r.trait_rolls[array_length(r.trait_rolls, 1)] <> r.die then raise exception 'That die didn''t ace.'; end if;
    r.trait_rolls := r.trait_rolls || (1 + floor(random() * r.die)::int);
  end if;
  r := public.sw_score(r);
  update public.sw_rolls set trait_rolls = r.trait_rolls, wild_rolls = r.wild_rolls, total = r.total,
         outcome = r.outcome, raises = r.raises, pending = r.pending,
         best_total = r.total, best_outcome = r.outcome
   where id = r.id returning * into r;
  if not r.pending then r := public.sw_finish(r.id); end if;
  return to_jsonb(r);
end;
$$;

create or replace function public.sw_roll(
  p_trait text, p_mod int default 0, p_kind text default 'free',
  p_ctx uuid default null, p_request uuid default null, p_die int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); q public.sw_requests; r public.sw_rolls;
  m int := greatest(-10, least(10, coalesce(p_mod, 0)));
  k text := coalesce(p_kind, 'free'); c uuid := p_ctx; t text := p_trait;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if p_die is not null and not public.is_admin() then raise exception 'Only the GM picks a die directly.'; end if;
  if p_request is not null then
    select * into q from public.sw_requests where id = p_request;
    if q.id is null or not (me = any(q.targets)) then raise exception 'That roll isn''t for you.'; end if;
    if q.closed then raise exception 'The GM closed that roll.'; end if;
    select * into r from public.sw_rolls where request_id = q.id and user_id = me and pending limit 1;
    if r.id is not null then return to_jsonb(r); end if;          -- carry on with the aces
    if exists (select 1 from public.sw_rolls where request_id = q.id and user_id = me and rerolled_from is null) then
      raise exception 'You already rolled for this. You can ask the GM for a reroll.';
    end if;
    k := q.kind; c := q.context_id; m := q.modifier;
    if p_trait is null or not (lower(trim(p_trait)) = any(
         array(select lower(trim(x)) from regexp_split_to_table(q.trait, '\s+or\s+|/|,') x))) then
      t := trim(split_part(regexp_replace(q.trait, '\s+or\s+|/', ',', 'g'), ',', 1));
    end if;
  elsif k = 'freetime' then
    raise exception 'Roll free time from MyTime.';
  end if;
  if k = 'message' and not (public.is_member(c) or public.is_admin()) then raise exception 'You''re not in that chat.'; end if;
  if coalesce(trim(t), '') = '' then raise exception 'Pick a trait.'; end if;

  r := public.sw_do_roll(me, t, m, k, c, p_request, p_die);
  if not r.pending then r := public.sw_finish(r.id); end if;
  return to_jsonb(r);
end;
$$;

-- Can this roll still be rerolled? Says why not.
create or replace function public.sw_reroll_check(prev public.sw_rolls) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if prev.pending then raise exception 'Finish rolling first.'; end if;
  if prev.outcome = 'crit_fail' then raise exception 'Snake eyes can''t be rerolled.'; end if;
  if exists (select 1 from public.sw_rolls where rerolled_from = prev.id) then
    raise exception 'Reroll the latest result instead.';
  end if;
  if prev.context_kind = 'freetime' and exists (
       select 1 from public.ft_entries where id = prev.context_id and status = 'rolled') then
    raise exception 'The GM has already made the call on that roll.';
  end if;
end;
$$;
revoke all on function public.sw_reroll_check(public.sw_rolls) from public, anon, authenticated;

-- Player: ask the GM for a reroll.
create or replace function public.sw_ask_reroll(p_roll uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.sw_rolls;
begin
  select * into r from public.sw_rolls where id = p_roll and user_id = auth.uid() for update;
  if r.id is null then raise exception 'That roll isn''t yours.'; end if;
  perform public.sw_reroll_check(r);
  if r.reroll_state = 'asked' then return; end if;
  if r.reroll_state is not null then raise exception 'The GM has already answered that one.'; end if;
  update public.sw_rolls set reroll_state = 'asked' where id = r.id;
  perform public.ft_notify_admins('sw_reroll_ask', 'Reroll requested',
    (select username from public.profiles where id = r.user_id) || ' · ' || r.label || ' ' || r.best_total, r.id);
end;
$$;

-- GM: allow it or not.
create or replace function public.sw_answer_reroll(p_roll uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r public.sw_rolls;
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  select * into r from public.sw_rolls where id = p_roll for update;
  if r.id is null then raise exception 'That roll is gone.'; end if;
  if r.reroll_state = 'used' then raise exception 'They already rerolled that one.'; end if;
  if p_ok then perform public.sw_reroll_check(r); end if;
  update public.sw_rolls set reroll_state = case when p_ok then 'granted' else 'declined' end where id = r.id;
  if to_regprocedure('public.push_notification(uuid,text,text,text,text,text,uuid,text)') is not null then
    perform public.push_notification(r.user_id, 'mytime', 'sw_reroll_answer',
      case when p_ok then 'Reroll granted' else 'No reroll this time' end,
      r.label || ' ' || r.best_total,
      case when r.context_kind = 'freetime' then 'mytime.html#freetime' else 'mytime.html#transcript' end, r.id, null);
  end if;
end;
$$;

-- Player: use a reroll the GM granted. The better total is kept.
create or replace function public.sw_reroll(p_roll uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare prev public.sw_rolls; r public.sw_rolls;
begin
  select * into prev from public.sw_rolls where id = p_roll and user_id = auth.uid() for update;
  if prev.id is null then raise exception 'That roll isn''t yours.'; end if;
  perform public.sw_reroll_check(prev);
  if prev.reroll_state is distinct from 'granted' then raise exception 'Ask the GM for a reroll first.'; end if;
  update public.sw_rolls set reroll_state = 'used' where id = prev.id;
  r := public.sw_do_roll(prev.user_id, prev.trait, prev.modifier, prev.context_kind, prev.context_id,
                         prev.request_id, null, prev, prev.context_kind <> 'freetime');
  if not r.pending then r := public.sw_finish(r.id); end if;
  return to_jsonb(r);
end;
$$;

revoke all on function public.sw_ask_reroll(uuid), public.sw_answer_reroll(uuid, boolean) from public, anon;
grant execute on function public.sw_ask_reroll(uuid), public.sw_answer_reroll(uuid, boolean),
  public.sw_reroll(uuid), public.sw_ace(uuid, text), public.sw_roll(text,int,text,uuid,uuid,int) to authenticated;

notify pgrst, 'reload schema';
