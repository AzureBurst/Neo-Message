-- =====================================================================
--  MyTime <-> NeoRoll (the Minecraft dice mod)
--
--  The website owns how a character is built. NeoRoll owns what is
--  happening to them in play: Wounds, Fatigue, trackers, Overdrive.
--  Merit is one log both can add to.
--
--  * The GM makes a one-time code here and types /nsync register <code>
--    in game. NeoRoll gets its own token, separate from the bank's: it
--    can't touch money, and the bank mod can't read sheets.
--  * Which Minecraft player is which account comes from the bank app's
--    links, so nobody links twice.
--  * neo_pull hands out sheets that changed. neo_push takes live state,
--    Merit and edits the GM made in game.
--  * An in-game edit says what the value was before. If the website has
--    a different value by then, nothing is overwritten: it's kept as a
--    conflict for the GM to settle on the GM page.
--
--  Run after bank.sql and mytime-hero.sql. Safe to run more than once.
--  If you re-run mytime-hero.sql, run this again after it.
-- =====================================================================

create table if not exists public.neo_links (
  server_id    uuid primary key references public.bank_servers(id) on delete cascade,
  token_hash   text not null unique,
  linked_at    timestamptz not null default now(),
  last_sync_at timestamptz,
  mod_version  text
);
create table if not exists public.neo_codes (
  code_hash  text primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  server_id  uuid not null references public.bank_servers(id) on delete cascade,
  expires_at timestamptz not null
);
-- Edits already handled, so a repeat does nothing.
create table if not exists public.neo_seen (
  id uuid primary key,
  at timestamptz not null default now()
);
create table if not exists public.neo_conflicts (
  id         uuid primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  field      text not null,
  key        text,
  website    jsonb,
  minecraft  jsonb,
  by_name    text,
  created_at timestamptz not null default now()
);
-- No policies and no grants on the first three: only the functions below use them.
alter table public.neo_links     enable row level security;
alter table public.neo_codes     enable row level security;
alter table public.neo_seen      enable row level security;
alter table public.neo_conflicts enable row level security;
revoke all on public.neo_links, public.neo_codes, public.neo_seen, public.neo_conflicts from anon, authenticated;
grant select on public.neo_conflicts to authenticated;
drop policy if exists neo_conflicts_gm on public.neo_conflicts;
create policy neo_conflicts_gm on public.neo_conflicts for select to authenticated using (public.is_admin());

-- live_rev counts changes to the live numbers made on the website, so
-- NeoRoll knows to take them instead of sending its own over the top.
alter table public.sw_sheets add column if not exists live_rev int not null default 1;

create or replace function public.sw_sheet_rev() returns trigger
language plpgsql set search_path = public as $$
declare skip text[] := array['live','live_rev','bennies','wounds','fatigue','updated_at','rev'];
begin
  new.rev := old.rev + case when to_jsonb(new) - skip is distinct from to_jsonb(old) - skip
                              or current_setting('neo.bump', true) = '1' then 1 else 0 end;
  new.live_rev := old.live_rev + case
    when current_setting('neo.sync', true) is distinct from '1'
     and (new.wounds, new.fatigue, new.live - 'at' - 'from') is distinct from (old.wounds, old.fatigue, old.live - 'at' - 'from')
    then 1 else 0 end;
  return new;
end;
$$;

create or replace function public.sw_gm_rev() returns trigger
language plpgsql set search_path = public as $$
declare skip text[] := array['notes','updated_at','rev'];
begin
  new.rev := old.rev + case when to_jsonb(new) - skip is distinct from to_jsonb(old) - skip
                              or current_setting('neo.bump', true) = '1' then 1 else 0 end;
  return new;
end;
$$;


-- ---------------------------------------------------------------------
--  Linking
-- ---------------------------------------------------------------------

create or replace function public.neo_server_for(p_token text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare sid uuid;
begin
  select server_id into sid from public.neo_links where token_hash = public.bank_hash(coalesce(p_token, ''));
  if sid is null then raise exception 'NeoRoll is no longer linked to MyTime. Register it again.'; end if;
  return sid;
end;
$$;
revoke all on function public.neo_server_for(text) from public, anon, authenticated;

create or replace function public.neo_make_code(p_server uuid) returns text
language plpgsql security definer set search_path = public as $$
declare raw text;
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  if not exists (select 1 from public.bank_servers where id = p_server) then raise exception 'That server is gone.'; end if;
  delete from public.neo_codes where expires_at < now() or user_id = auth.uid();
  raw := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  insert into public.neo_codes values (public.bank_hash(raw), auth.uid(), p_server, now() + interval '15 minutes');
  return substr(raw, 1, 4) || '-' || substr(raw, 5, 4) || '-' || substr(raw, 9, 4);
end;
$$;

create or replace function public.neo_register(p_code text, p_version text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.neo_codes; token text;
begin
  delete from public.neo_codes where code_hash = public.bank_hash(public.bank_clean(p_code)) and expires_at > now() returning * into c;
  if c.code_hash is null or not exists (select 1 from public.profiles where id = c.user_id and is_admin) then
    raise exception 'That code is wrong or has expired. Make a new one on the MyTime GM page.';
  end if;
  token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.neo_links (server_id, token_hash, mod_version) values (c.server_id, public.bank_hash(token), left(p_version, 40))
  on conflict (server_id) do update set token_hash = excluded.token_hash, linked_at = now(), last_sync_at = null, mod_version = excluded.mod_version;
  return jsonb_build_object('token', token, 'server', (select name from public.bank_servers where id = c.server_id));
end;
$$;

create or replace function public.neo_unlink(p_server uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  delete from public.neo_links where server_id = p_server;
end;
$$;

-- GM page: servers, when they last synced, and who isn't linked.
create or replace function public.neo_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  return jsonb_build_object('servers', coalesce((select jsonb_agg(jsonb_build_object(
      'id', b.id, 'name', b.name, 'linked', l.server_id is not null, 'last_sync_at', l.last_sync_at, 'version', l.mod_version,
      'players', (select count(*) from public.bank_accounts a join public.sw_sheets s on s.user_id = a.profile_id where a.server_id = b.id),
      'missing', coalesce((select jsonb_agg(p.username order by p.username) from public.sw_sheets s join public.profiles p on p.id = s.user_id
                   where not p.is_admin and not exists (select 1 from public.bank_accounts a where a.server_id = b.id and a.profile_id = s.user_id)), '[]')
    ) order by b.created_at) from public.bank_servers b left join public.neo_links l on l.server_id = b.id), '[]'));
end;
$$;


-- ---------------------------------------------------------------------
--  Website -> NeoRoll
-- ---------------------------------------------------------------------

create or replace function public.neo_live_of(s public.sw_sheets) returns jsonb
language sql immutable as $$
  select jsonb_build_object('live_rev', s.live_rev, 'wounds', s.wounds, 'fatigue', s.fatigue,
    'overdrive', coalesce(s.live->>'overdrive', 'ready'), 'scene_style', coalesce(s.live->>'scene_style', ''),
    'trackers', coalesce(s.live->'trackers', '[]'));
$$;

--  p_have  what NeoRoll already holds: {"<mc uuid>": {"rev":3,"gm_rev":1,"live_rev":2}, …}
--  p_only  one player's uuid, or null for everyone linked
--  Holds Tier and other GM details: NeoRoll must keep them on the server.
create or replace function public.neo_pull(p_token text, p_have jsonb default '{}', p_only uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sid uuid := public.neo_server_for(p_token); out_ jsonb;
begin
  update public.neo_links set last_sync_at = now() where server_id = sid;
  select jsonb_build_object(
    'format', 'neo-sync/1',
    'tiers', coalesce((select jsonb_agg(to_jsonb(t) order by tier) from public.sw_tiers t), '[]'),
    'unlinked', coalesce((select jsonb_agg(jsonb_build_object('uuid', mc_uuid, 'name', mc_name)) from public.bank_accounts
                           where server_id = sid and profile_id is null), '[]'),
    'players', coalesce(jsonb_agg(jsonb_build_object(
        'uuid', a.mc_uuid,
        'merit', (select coalesce(sum(amount), 0) from public.sw_merit m where m.user_id = s.user_id))
      || case when s.live_rev > coalesce((h->>'live_rev')::int, 0) then jsonb_build_object('live', public.neo_live_of(s)) else '{}' end
      || case when s.rev = (h->>'rev')::int and coalesce(g.rev, 0) = coalesce((h->>'gm_rev')::int, -1) then '{}'::jsonb else jsonb_build_object('sheet', jsonb_build_object(
        'rev', s.rev, 'gm_rev', coalesce(g.rev, 0),
        'name', coalesce(nullif(btrim(mp.char_name), ''), p.username),
        'hero_name', coalesce(s.hero->>'hero_name', ''), 'archetype', coalesce(s.hero->>'archetype', ''), 'style', coalesce(s.hero->>'style', ''),
        'attributes', s.attributes, 'skills', s.skills, 'derived', s.derived,
        'power', jsonb_build_object('name', coalesce(s.power->>'name', ''), 'trigger', coalesce(s.power->>'trigger', ''),
                                    'tells', coalesce(s.power->>'tells', ''), 'weaknesses', coalesce(s.power->>'weaknesses', '')),
        'abilities', coalesce((select jsonb_agg(jsonb_build_object('name', x->>'name', 'type', coalesce(x->>'type', ''),
              'level', coalesce(nullif(substring(x->>'level' from '\d+'), ''), '0')::int, 'range', coalesce(x->>'range', ''),
              'desc', coalesce(x->>'desc', ''), 'signature', coalesce((x->>'signature')::boolean, false), 'weakness', coalesce(x->>'weakness', '')) order by n)
            from jsonb_array_elements(coalesce(s.power->'abilities', '[]')) with ordinality z(x, n)), '[]'),
        'edges', s.edges, 'hindrances', s.hindrances, 'gear', s.gear, 'suits', s.suits,
        'overdrive', coalesce(s.hero->'overdrive', '{}'), 'flaw', coalesce(s.hero->'flaw', '{}'),
        'gm', jsonb_build_object('tier', g.tier, 'stage', g.stage, 'overcap', g.overcap, 'flaw_levels', coalesce(g.flaw_levels, 0),
              'training', coalesce(g.training, 0), 'wild_die', g.wild_die, 'crucible', coalesce(g.crucible, false),
              'primed', coalesce(g.primed, false), 'notoriety', coalesce(g.notoriety, 0)))) end), '[]'))
    into out_
    from public.bank_accounts a
    join public.sw_sheets s on s.user_id = a.profile_id
    join public.profiles  p on p.id = s.user_id
    left join public.mt_profiles mp on mp.user_id = s.user_id
    left join public.sw_gm g on g.user_id = s.user_id
    left join lateral (select p_have->(a.mc_uuid::text) as h) hv on true
   where a.server_id = sid and (p_only is null or a.mc_uuid = p_only);
  return out_;
end;
$$;


-- ---------------------------------------------------------------------
--  NeoRoll -> website
-- ---------------------------------------------------------------------

-- Reads or writes one field of a build. p_write false: returns the value.
--   attribute <name>   {"die":8,"mod":0}
--   skill <name>       {"die":8,"mod":0,"attr":"agility"}, or null to remove
--   ability <name>     {"level":2,"type":…,"range":…,"desc":…,"signature":…,"weakness":…}, or null
--   edge <name>        {"desc":"…"}, or null
--   hero <hero_name|archetype|style>            text
--   gm <tier|stage|overcap|flaw_levels|training|wild_die>
create or replace function public.neo_field(p_user uuid, p_field text, p_key text, p_write boolean, p_value jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.sw_sheets; g public.sw_gm; k text := btrim(coalesce(p_key, '')); i int; list jsonb; cur jsonb; v jsonb := nullif(p_value, 'null');
begin
  select * into s from public.sw_sheets where user_id = p_user for update;
  if p_write and p_field in ('attribute', 'skill') and v is not null
     and (coalesce((v->>'die')::int, 0) not in (4,6,8,10,12) or coalesce((v->>'mod')::int, 0) not between -9 and 20) then
    raise exception 'That isn''t a die: %', v;
  end if;
  if p_field = 'attribute' then
    if lower(k) not in ('agility','smarts','spirit','strength','vigor') then raise exception 'Unknown attribute %', k; end if;
    cur := s.attributes->lower(k);
    if p_write then
      if v is null then raise exception 'An attribute can''t be removed.'; end if;
      update public.sw_sheets set attributes = jsonb_set(attributes, array[lower(k)], jsonb_build_object('die', (v->>'die')::int, 'mod', coalesce((v->>'mod')::int, 0))) where user_id = p_user;
    end if;
    return jsonb_build_object('die', coalesce((cur->>'die')::int, 4), 'mod', coalesce((cur->>'mod')::int, 0));
  elsif p_field in ('skill', 'ability', 'edge') then
    if k = '' then raise exception 'That edit has no name.'; end if;
    list := case p_field when 'skill' then s.skills when 'edge' then s.edges else coalesce(s.power->'abilities', '[]') end;
    select (n - 1)::int, x into i, cur from jsonb_array_elements(list) with ordinality z(x, n) where lower(x->>'name') = lower(k) limit 1;
    if p_write then
      if v is null then if i is not null then list := list - i; end if;
      else
        if p_field = 'skill' then
          v := jsonb_build_object('die', (v->>'die')::int, 'mod', coalesce((v->>'mod')::int, 0), 'attr', coalesce(v->>'attr', cur->>'attr', 'smarts'));
        elsif p_field = 'ability' and v ? 'level' then v := v || jsonb_build_object('level', v->>'level');
        end if;
        v := coalesce(cur, jsonb_build_object('name', k)) || (v - 'name');
        list := case when i is null then list || jsonb_build_array(v) else jsonb_set(list, array[i::text], v) end;
      end if;
      update public.sw_sheets set
        skills = case when p_field = 'skill' then list else skills end,
        edges  = case when p_field = 'edge'  then list else edges end,
        power  = case when p_field = 'ability' then coalesce(power, '{}') || jsonb_build_object('abilities', list) else power end
       where user_id = p_user;
    end if;
    if cur is null then return null; end if;
    return case p_field
      when 'skill' then jsonb_build_object('die', coalesce((cur->>'die')::int, 4), 'mod', coalesce((cur->>'mod')::int, 0))
      when 'edge'  then jsonb_build_object('desc', coalesce(cur->>'desc', ''))
      else jsonb_build_object('level', coalesce(nullif(substring(cur->>'level' from '\d+'), ''), '0')::int, 'type', coalesce(cur->>'type', ''),
             'range', coalesce(cur->>'range', ''), 'desc', coalesce(cur->>'desc', ''), 'signature', coalesce((cur->>'signature')::boolean, false),
             'weakness', coalesce(cur->>'weakness', '')) end;
  elsif p_field = 'hero' then
    if k not in ('hero_name', 'archetype', 'style') then raise exception 'Unknown field %', k; end if;
    if p_write then update public.sw_sheets set hero = hero || jsonb_build_object(k, coalesce(v #>> '{}', '')) where user_id = p_user; end if;
    return to_jsonb(coalesce(s.hero->>k, ''));
  elsif p_field = 'gm' then
    if k not in ('tier', 'stage', 'overcap', 'flaw_levels', 'training', 'wild_die') then raise exception 'Unknown field %', k; end if;
    insert into public.sw_gm (user_id) values (p_user) on conflict do nothing;
    select * into g from public.sw_gm where user_id = p_user for update;
    if p_write then
      if k in ('stage', 'overcap') then execute format('update public.sw_gm set %I = $1, updated_at = now() where user_id = $2', k) using nullif(v #>> '{}', ''), p_user;
      else execute format('update public.sw_gm set %I = $1, updated_at = now() where user_id = $2', k)
        using case when k in ('flaw_levels', 'training') then coalesce((v #>> '{}')::int, 0) else nullif((v #>> '{}')::int, 0) end, p_user; end if;
    end if;
    return nullif(to_jsonb(g)->k, 'null');
  end if;
  raise exception 'Unknown field %', p_field;
end;
$$;
revoke all on function public.neo_field(uuid, text, text, boolean, jsonb) from public, anon, authenticated;

-- Is `was` what the website still has? Only the parts NeoRoll sent count,
-- and "not set", 0 and '' are the same thing.
create or replace function public.neo_same(cur jsonb, was jsonb) returns boolean
language plpgsql immutable as $$
declare k text;
begin
  cur := nullif(cur, 'null'); was := nullif(was, 'null');
  if jsonb_typeof(cur) = 'object' and jsonb_typeof(was) = 'object' then
    for k in select jsonb_object_keys(was) loop
      if k <> 'attr' and not public.neo_same(cur->k, was->k) then return false; end if;
    end loop;
    return true;
  end if;
  if jsonb_typeof(cur) = 'object' or jsonb_typeof(was) = 'object' then return false; end if;
  return coalesce(nullif(nullif(lower(cur #>> '{}'), ''), '0'), 'false') = coalesce(nullif(nullif(lower(was #>> '{}'), ''), '0'), 'false');
end;
$$;

--  p_data:
--    live  [{uuid, live_rev, at, wounds, fatigue, overdrive:'ready'|'used', scene_style, trackers:[{name,value,max}]}]
--    merit [{id, uuid, amount, reason, by, at}]
--    edits [{id, uuid, field, key, was, now, by}]
--  Returns {saved:[ids], live_saved:[uuids], stale:[{uuid, live}], conflicts:[…], failed:[{id|uuid, error}], unlinked:[uuids]}
--  Everything in saved, conflicts and failed can leave NeoRoll's waiting list.
create or replace function public.neo_push(p_token text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  sid uuid := public.neo_server_for(p_token); it jsonb; who uuid; s public.sw_sheets; cur jsonb; seen timestamptz; mid uuid;
  saved jsonb := '[]'; live_saved jsonb := '[]'; stale jsonb := '[]'; conflicts jsonb := '[]'; failed jsonb := '[]'; unlinked jsonb := '[]';
begin
  if jsonb_array_length(coalesce(p_data->'live', '[]')) + jsonb_array_length(coalesce(p_data->'merit', '[]'))
     + jsonb_array_length(coalesce(p_data->'edits', '[]')) > 1000 then raise exception 'Too much in one sync.'; end if;
  perform pg_advisory_xact_lock(hashtext('neo:' || sid));
  update public.neo_links set last_sync_at = now() where server_id = sid;
  perform set_config('neo.sync', '1', true);

  -- edits first, so a trait changed mid-fight is in place before anything else
  for it in select * from jsonb_array_elements(coalesce(p_data->'edits', '[]')) loop
    begin
      if exists (select 1 from public.neo_seen where id = (it->>'id')::uuid) then saved := saved || (it->'id'); continue; end if;
      select a.profile_id into who from public.bank_accounts a join public.sw_sheets x on x.user_id = a.profile_id
       where a.server_id = sid and a.mc_uuid = (it->>'uuid')::uuid;
      if who is null then unlinked := unlinked || (it->'uuid'); continue; end if;
      cur := public.neo_field(who, it->>'field', it->>'key', false);
      if public.neo_same(cur, it->'now') and public.neo_same(it->'now', cur) then null;       -- already so
      elsif public.neo_same(cur, it->'was') then
        perform public.neo_field(who, it->>'field', it->>'key', true, it->'now');
      else
        insert into public.neo_conflicts (id, user_id, field, key, website, minecraft, by_name)
        values ((it->>'id')::uuid, who, it->>'field', it->>'key', cur, it->'now', left(it->>'by', 60));
        conflicts := conflicts || jsonb_build_object('id', it->'id', 'uuid', it->'uuid', 'field', it->'field', 'key', it->'key', 'website', cur, 'minecraft', it->'now');
        insert into public.neo_seen (id) values ((it->>'id')::uuid);
        perform public.ft_notify_admins('neo_conflict', 'Changed in both places',
          (select username from public.profiles where id = who) || ' · ' || coalesce(it->>'key', it->>'field'), (it->>'id')::uuid);
        continue;
      end if;
      insert into public.neo_seen (id) values ((it->>'id')::uuid);
      saved := saved || (it->'id');
    exception when others then
      failed := failed || jsonb_build_object('id', it->'id', 'error', sqlerrm);
    end;
  end loop;

  for it in select * from jsonb_array_elements(coalesce(p_data->'merit', '[]')) loop
    begin
      if exists (select 1 from public.sw_merit where source_id = (it->>'id')::uuid)
         or exists (select 1 from public.neo_seen where id = (it->>'id')::uuid) then saved := saved || (it->'id'); continue; end if;
      select profile_id into who from public.bank_accounts where server_id = sid and mc_uuid = (it->>'uuid')::uuid;
      if who is null then unlinked := unlinked || (it->'uuid'); continue; end if;
      seen := least(coalesce((it->>'at')::timestamptz, now()), now());
      insert into public.sw_merit (user_id, amount, reason, source, source_id, created_by, created_at)
      values (who, (it->>'amount')::int, coalesce(nullif(left(btrim(it->>'reason'), 200), ''), 'Earned in play'), 'neoroll', (it->>'id')::uuid, null, seen)
      returning id into mid;
      if btrim(coalesce(it->>'by', '')) <> '' then
        insert into public.sw_merit_notes (merit_id, note) values (mid, 'Given in game by ' || left(it->>'by', 60));
      end if;
      insert into public.neo_seen (id) values ((it->>'id')::uuid);     -- still counts if the GM removes the entry later
      saved := saved || (it->'id');
    exception when others then
      failed := failed || jsonb_build_object('id', it->'id', 'error', sqlerrm);
    end;
  end loop;

  for it in select * from jsonb_array_elements(coalesce(p_data->'live', '[]')) loop
    begin
      select x.* into s from public.bank_accounts a join public.sw_sheets x on x.user_id = a.profile_id
       where a.server_id = sid and a.mc_uuid = (it->>'uuid')::uuid for update of x;
      if s.user_id is null then unlinked := unlinked || (it->'uuid'); continue; end if;
      if coalesce((it->>'live_rev')::int, 0) < s.live_rev then      -- the GM changed it here since: that wins
        stale := stale || jsonb_build_object('uuid', it->'uuid', 'live', public.neo_live_of(s)); continue;
      end if;
      seen := least(coalesce((it->>'at')::timestamptz, now()), now());
      if s.live->>'from' = 'neoroll' and seen < (s.live->>'at')::timestamptz then live_saved := live_saved || (it->'uuid'); continue; end if;
      update public.sw_sheets set
        wounds  = greatest(0, coalesce((it->>'wounds')::int, wounds)),
        fatigue = greatest(0, coalesce((it->>'fatigue')::int, fatigue)),
        live = live || jsonb_build_object('at', seen, 'from', 'neoroll')
          || case when it->>'overdrive' in ('ready', 'used') then jsonb_build_object('overdrive', it->>'overdrive') else '{}' end
          || case when it ? 'scene_style' then jsonb_build_object('scene_style', case when it->>'scene_style' in ('force','guard','finesse') then it->>'scene_style' end) else '{}' end
          || case when jsonb_typeof(it->'trackers') = 'array' then jsonb_build_object('trackers', (
               select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name', left(t->>'name', 40), 'value', (t->>'value')::int, 'max', (t->>'max')::int))), '[]')
                 from (select t from jsonb_array_elements(it->'trackers') t where btrim(coalesce(t->>'name', '')) <> '' and coalesce(t->>'hidden', 'false') <> 'true' limit 20) q)) else '{}' end
       where user_id = s.user_id;
      live_saved := live_saved || (it->'uuid');
    exception when others then
      failed := failed || jsonb_build_object('uuid', it->'uuid', 'error', sqlerrm);
    end;
  end loop;

  delete from public.neo_seen where at < now() - interval '180 days';
  return jsonb_build_object('saved', saved, 'live_saved', live_saved, 'stale', stale, 'conflicts', conflicts, 'failed', failed, 'unlinked', unlinked);
end;
$$;

-- GM: settle a conflict. Either way NeoRoll picks up the answer on its next pull.
create or replace function public.neo_resolve(p_id uuid, p_minecraft boolean) returns void
language plpgsql security definer set search_path = public as $$
declare c public.neo_conflicts;
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  delete from public.neo_conflicts where id = p_id returning * into c;
  if c.id is null then raise exception 'That one is already settled.'; end if;
  if p_minecraft then perform public.neo_field(c.user_id, c.field, c.key, true, c.minecraft); end if;
  perform set_config('neo.bump', '1', true);
  update public.sw_sheets set updated_at = now() where user_id = c.user_id;
  update public.sw_gm     set updated_at = now() where user_id = c.user_id;
  perform set_config('neo.bump', '', true);
end;
$$;

revoke all on function public.neo_make_code(uuid), public.neo_unlink(uuid), public.neo_status(), public.neo_resolve(uuid, boolean) from public, anon;
grant execute on function public.neo_make_code(uuid), public.neo_unlink(uuid), public.neo_status(), public.neo_resolve(uuid, boolean) to authenticated;
-- The Minecraft server has no account; these check its code or token.
revoke all on function public.neo_register(text, text), public.neo_pull(text, jsonb, uuid), public.neo_push(text, jsonb) from public;
grant execute on function public.neo_register(text, text), public.neo_pull(text, jsonb, uuid), public.neo_push(text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
