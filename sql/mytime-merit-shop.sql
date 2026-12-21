-- =====================================================================
--  MyTime: the Merit shop
--
--  Offers get a price in Merit and, if the GM wants, the change they
--  make to a sheet. When the GM approves a pick, one step spends the
--  Merit, changes the sheet and tells the player. Undo reverses it.
--
--  What an offer can do (mt_shop_items.change):
--    {"type":"skills"}          +1 die in two skills below their
--                               attribute, or in one other skill
--    {"type":"attribute"}       +1 die in an attribute the player picks
--    {"type":"trait","name":…}  +1 die in the trait named
--    {"type":"new_skill"}       a new skill at d4
--    {"type":"edge","name":…}   an Edge; with no name the player says which
--    {"type":"training"}        +1 Level, put into an ability or kept
--    null                       nothing; the GM edits the sheet by hand
--
--  Run after mytime-hero.sql. Safe to run more than once.
-- =====================================================================

alter table public.mt_shop_items    add column if not exists merit_cost int check (merit_cost between 0 and 1000);
alter table public.mt_shop_items    add column if not exists change     jsonb;
alter table public.mt_shop_requests add column if not exists merit_cost int;
alter table public.mt_shop_requests add column if not exists change     jsonb;
alter table public.mt_shop_requests add column if not exists picks      text[] not null default '{}';
alter table public.mt_shop_requests add column if not exists applied    jsonb;      -- what approval did, for Undo

-- ---------------------------------------------------------------------
--  Helpers
-- ---------------------------------------------------------------------

-- One step up or down: d4 … d12, then d12+1, d12+2 …
create or replace function public.sw_step(t jsonb, p_up boolean) returns jsonb
language plpgsql immutable as $$
declare d int := coalesce((t->>'die')::int, 4); m int := coalesce((t->>'mod')::int, 0);
begin
  if p_up then
    if d < 12 then d := d + 2; else m := m + 1; end if;
  elsif d = 12 and m > 0 then m := m - 1;
  elsif d > 4 then d := d - 2;
  else raise exception 'That is already at d4.';
  end if;
  return coalesce(t, '{}') || jsonb_build_object('die', d, 'mod', m);
end;
$$;

-- Where a skill sits in the list, or null.
create or replace function public.sw_skill_at(p_skills jsonb, p_name text) returns int
language sql immutable as $$
  select (n - 1)::int from jsonb_array_elements(coalesce(p_skills, '[]')) with ordinality x(v, n)
   where lower(v->>'name') = lower(btrim(p_name)) limit 1;
$$;

-- The attribute a skill goes with. Anything unknown counts as Smarts.
create or replace function public.sw_skill_attr(p_name text) returns text
language sql immutable as $$
  select case
    when lower(btrim(p_name)) in ('athletics','boating','driving','fighting','piloting','riding','shooting','stealth','thievery') then 'agility'
    when lower(btrim(p_name)) in ('faith','focus','intimidation','performance','persuasion') then 'spirit'
    else 'smarts' end;
$$;

create or replace function public.sw_merit_total(p_user uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount), 0)::int from public.sw_merit where user_id = p_user;
$$;
revoke all on function public.sw_merit_total(uuid) from public, anon, authenticated;

-- Do these picks fit the offer? Only says things the player already knows.
create or replace function public.shop_check_picks(p_user uuid, c jsonb, p text[]) returns void
language plpgsql stable security definer set search_path = public as $$
declare s public.sw_sheets; n int := coalesce(array_length(p, 1), 0); x text; i int; sk jsonb; below int := 0;
        attrs text[] := array['agility','smarts','spirit','strength','vigor'];
begin
  if c is null then return; end if;
  select * into s from public.sw_sheets where user_id = p_user;
  if s.user_id is null then raise exception 'There is no sheet to change yet.'; end if;
  case c->>'type'
    when 'skills' then
      if n not between 1 and 2 then raise exception 'Pick one or two skills.'; end if;
      if n = 2 and lower(p[1]) = lower(p[2]) then raise exception 'Pick two different skills.'; end if;
      foreach x in array p loop
        i := public.sw_skill_at(s.skills, x);
        if i is null then raise exception '% isn''t on the sheet.', x; end if;
        sk := s.skills->i;
        if (sk->>'die')::int + 2 * coalesce((sk->>'mod')::int, 0)
           < coalesce((s.attributes->lower(coalesce(sk->>'attr','smarts'))->>'die')::int, 4)
             + 2 * coalesce((s.attributes->lower(coalesce(sk->>'attr','smarts'))->>'mod')::int, 0) then below := below + 1; end if;
      end loop;
      if n = 2 and below < 2 then
        raise exception 'Two skills only works when both are lower than their attribute. Pick one instead.';
      end if;
    when 'attribute' then
      if n <> 1 or not (lower(p[1]) = any(attrs)) then raise exception 'Pick one attribute.'; end if;
    when 'trait' then
      if not (lower(coalesce(c->>'name','')) = any(attrs)) and public.sw_skill_at(s.skills, c->>'name') is null then
        raise exception '% isn''t on the sheet.', coalesce(c->>'name', 'That trait');
      end if;
    when 'new_skill' then
      if n <> 1 or btrim(p[1]) = '' then raise exception 'Say which skill.'; end if;
      if public.sw_skill_at(s.skills, p[1]) is not null then raise exception '% is already on the sheet.', p[1]; end if;
    when 'edge' then
      if btrim(coalesce(c->>'name', '')) = '' and (n <> 1 or btrim(p[1]) = '') then raise exception 'Say which Edge.'; end if;
    when 'training' then
      if n > 1 then raise exception 'Pick one ability.'; end if;
      if n = 1 and not exists (select 1 from jsonb_array_elements(coalesce(s.power->'abilities','[]')) a where lower(a->>'name') = lower(p[1])) then
        raise exception '% isn''t one of the abilities.', p[1];
      end if;
    else raise exception 'This offer isn''t set up right. Tell the GM.';
  end case;
end;
$$;
revoke all on function public.shop_check_picks(uuid, jsonb, text[]) from public, anon, authenticated;


-- ---------------------------------------------------------------------
--  Picking
-- ---------------------------------------------------------------------

-- Price and change are copied from the offer, so nothing sent by the
-- browser can alter them and a later edit doesn't change a waiting pick.
create or replace function public.shop_check_request() returns trigger
language plpgsql security definer set search_path = public as $$
declare it public.mt_shop_items; have int; held int;
begin
  select * into it from public.mt_shop_items where id = new.item_id;
  if public.is_admin() and it.id is null then return new; end if;
  if it.id is null or (not public.is_admin() and (not it.active or (it.for_user is not null and it.for_user <> new.user_id))) then
    raise exception 'That isn''t on offer.';
  end if;
  perform pg_advisory_xact_lock(hashtext('merit:' || new.user_id));
  new.item_name := it.name; new.kind := it.kind;
  new.merit_cost := coalesce(it.merit_cost, 0); new.change := it.change; new.applied := null;
  new.picks := array(select btrim(x) from unnest(coalesce(new.picks, '{}')) x where btrim(x) <> '');
  perform public.shop_check_picks(new.user_id, new.change, new.picks);
  if array_length(new.picks, 1) > 0 then new.choice := array_to_string(new.picks, ', '); end if;
  if public.is_admin() then return new; end if;
  if exists (select 1 from public.mt_shop_requests where user_id = new.user_id and item_id = it.id and status = 'requested') then
    raise exception 'You''ve already picked that one. The GM will get to it.';
  end if;
  have := public.sw_merit_total(new.user_id);
  select coalesce(sum(merit_cost), 0) into held from public.mt_shop_requests where user_id = new.user_id and status = 'requested';
  if new.merit_cost > have - held then
    raise exception 'That costs % Merit and you have % free.', new.merit_cost, have - held;
  end if;
  return new;
end;
$$;


-- ---------------------------------------------------------------------
--  GM: approve and undo
-- ---------------------------------------------------------------------

--  p_cost   charge this instead of the listed price
--  p_apply  false: charge and mark done, but leave the sheet alone
--  p_force  let Merit go below zero
create or replace function public.shop_approve(
  p_request uuid, p_cost int default null, p_apply boolean default true,
  p_note text default null, p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare q public.mt_shop_requests; s public.sw_sheets; c jsonb; did jsonb := null;
        cost int; have int; x text; i int; e jsonb; t text;
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  select * into q from public.mt_shop_requests where id = p_request for update;
  if q.id is null then raise exception 'That pick is gone.'; end if;
  if q.status <> 'requested' then raise exception 'That one has already been answered.'; end if;
  perform pg_advisory_xact_lock(hashtext('merit:' || q.user_id));

  cost := coalesce(p_cost, q.merit_cost, 0);
  if cost < 0 then raise exception 'The price can''t be below zero.'; end if;
  have := public.sw_merit_total(q.user_id);
  if cost > have and not p_force then raise exception 'They have % Merit and this costs %.', have, cost; end if;

  c := q.change; t := c->>'type';
  if p_apply and c is not null then
    perform public.shop_check_picks(q.user_id, c, q.picks);
    select * into s from public.sw_sheets where user_id = q.user_id for update;
    if t in ('skills', 'attribute', 'trait') then
      foreach x in array case when t = 'trait' then array[c->>'name'] else q.picks end loop
        if lower(x) in ('agility','smarts','spirit','strength','vigor') then
          s.attributes := jsonb_set(s.attributes, array[lower(x)], public.sw_step(s.attributes->lower(x), true));
        else
          i := public.sw_skill_at(s.skills, x);
          s.skills := jsonb_set(s.skills, array[i::text], public.sw_step(s.skills->i, true));
        end if;
      end loop;
      did := jsonb_build_object('traits', to_jsonb(case when t = 'trait' then array[c->>'name'] else q.picks end));
    elsif t = 'new_skill' then
      s.skills := s.skills || jsonb_build_array(jsonb_build_object('name', q.picks[1], 'attr', public.sw_skill_attr(q.picks[1]), 'die', 4, 'mod', 0));
      did := jsonb_build_object('skill', q.picks[1]);
    elsif t = 'edge' then
      x := coalesce(nullif(btrim(coalesce(c->>'name', '')), ''), q.picks[1]);
      s.edges := s.edges || jsonb_build_array(jsonb_build_object('name', x, 'desc', coalesce(c->>'desc', '')));
      did := jsonb_build_object('edge', x);
    elsif t = 'training' then
      insert into public.sw_gm (user_id, training) values (q.user_id, 1)
        on conflict (user_id) do update set training = public.sw_gm.training + 1, updated_at = now();
      did := jsonb_build_object('training', 1);
      if array_length(q.picks, 1) = 1 then
        select jsonb_agg(case when lower(a->>'name') = lower(q.picks[1])
            then a || jsonb_build_object('level', (coalesce(nullif(substring(a->>'level' from '\d+'), ''), '0')::int + 1)::text) else a end order by n)
          into e from jsonb_array_elements(s.power->'abilities') with ordinality z(a, n);
        s.power := jsonb_set(s.power, '{abilities}', e);
        did := did || jsonb_build_object('ability', q.picks[1]);
      end if;
    end if;
    update public.sw_sheets set attributes = s.attributes, skills = s.skills, edges = s.edges, power = s.power, updated_at = now()
     where user_id = q.user_id;
  end if;

  if cost > 0 then
    insert into public.sw_merit (user_id, amount, reason, source, source_id)
    values (q.user_id, -cost, left(q.item_name || coalesce(': ' || nullif(q.choice, ''), ''), 200), 'shop', q.id);
  end if;
  update public.mt_shop_requests
     set status = 'done', merit_cost = cost, applied = did, gm_note = nullif(btrim(coalesce(p_note, '')), ''), decided_at = now()
   where id = q.id;
  return jsonb_build_object('spent', cost, 'applied', did, 'left', have - cost);
end;
$$;

-- GM: take an approved pick back. The Merit returns, the change is
-- reversed, and the pick waits for the GM again.
create or replace function public.shop_undo(p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
declare q public.mt_shop_requests; s public.sw_sheets; x text; i int; e jsonb;
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  select * into q from public.mt_shop_requests where id = p_request for update;
  if q.id is null or q.status <> 'done' then raise exception 'Only an approved pick can be undone.'; end if;
  if q.applied is not null then
    select * into s from public.sw_sheets where user_id = q.user_id for update;
    for x in select jsonb_array_elements_text(coalesce(q.applied->'traits', '[]')) loop
      if lower(x) in ('agility','smarts','spirit','strength','vigor') then
        s.attributes := jsonb_set(s.attributes, array[lower(x)], public.sw_step(s.attributes->lower(x), false));
      else
        i := public.sw_skill_at(s.skills, x);
        if i is not null then s.skills := jsonb_set(s.skills, array[i::text], public.sw_step(s.skills->i, false)); end if;
      end if;
    end loop;
    if q.applied ? 'skill' then
      i := public.sw_skill_at(s.skills, q.applied->>'skill');
      if i is not null then s.skills := s.skills - i; end if;
    end if;
    if q.applied ? 'edge' then
      select (max(n) - 1)::int into i from jsonb_array_elements(s.edges) with ordinality z(v, n) where v->>'name' = q.applied->>'edge';
      if i is not null then s.edges := s.edges - i; end if;
    end if;
    if q.applied ? 'training' then
      update public.sw_gm set training = greatest(training - 1, 0), updated_at = now() where user_id = q.user_id;
    end if;
    if q.applied ? 'ability' then
      select jsonb_agg(case when lower(a->>'name') = lower(q.applied->>'ability')
          then a || jsonb_build_object('level', greatest(coalesce(nullif(substring(a->>'level' from '\d+'), ''), '0')::int - 1, 0)::text) else a end order by n)
        into e from jsonb_array_elements(s.power->'abilities') with ordinality z(a, n);
      s.power := jsonb_set(s.power, '{abilities}', coalesce(e, '[]'));
    end if;
    update public.sw_sheets set attributes = s.attributes, skills = s.skills, edges = s.edges, power = s.power, updated_at = now()
     where user_id = q.user_id;
  end if;
  delete from public.sw_merit where source_id = q.id;
  update public.mt_shop_requests set status = 'requested', applied = null, decided_at = null where id = q.id;
end;
$$;

revoke all on function public.shop_approve(uuid, int, boolean, text, boolean), public.shop_undo(uuid) from public, anon;
grant execute on function public.shop_approve(uuid, int, boolean, text, boolean), public.shop_undo(uuid) to authenticated;

notify pgrst, 'reload schema';
