-- =====================================================================
--  Bank of Ryton
--  Run once in the Supabase SQL Editor (after schema.sql, story-clock.sql,
--  notifications-v2.sql and city-web.sql). Safe to run again.
--
--   bank_servers     Minecraft servers linked by the GM.
--   bank_accounts    One per Minecraft player per server. The GM ties it to
--                    a Neo Message account (or the player links their own).
--   bank_entries     The payment history. The GM can edit it; editing a
--                    record never moves money.
--   bank_transfers   Money sent from the app.
--   bank_orders      Balance changes waiting for the server to apply them.
--
--  The Minecraft server never gets the service_role key. It signs in to the
--  three server functions with its own token, which it receives once when an
--  operator registers it with a code made by the GM.
-- =====================================================================


create table if not exists public.bank_servers (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references public.profiles(id) on delete cascade,
  name         text not null default 'Minecraft server' check (char_length(name) between 1 and 60),
  linked       boolean not null default true,
  last_sync_at timestamptz,
  created_at   timestamptz not null default now()
);

-- Token fingerprints. No policies: nothing but the functions below can read it.
create table if not exists public.bank_server_keys (
  server_id  uuid primary key references public.bank_servers(id) on delete cascade,
  token_hash text not null unique
);

-- Short-lived one-use codes. Also function-only.
create table if not exists public.bank_codes (
  code_hash  text primary key,
  kind       text not null check (kind in ('server', 'player')),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  server_id  uuid references public.bank_servers(id) on delete cascade,
  expires_at timestamptz not null
);

create table if not exists public.bank_accounts (
  id         uuid primary key default gen_random_uuid(),
  server_id  uuid not null references public.bank_servers(id) on delete cascade,
  mc_uuid    uuid not null,
  mc_name    text not null,
  profile_id uuid references public.profiles(id) on delete set null,
  balance    numeric(20,2) not null default 0,
  balance_at timestamptz not null default now(),
  unique (server_id, mc_uuid)
);
-- A player has at most one account on each server.
create unique index if not exists bank_one_account
  on public.bank_accounts (server_id, profile_id) where profile_id is not null;

create table if not exists public.bank_transfers (
  id           uuid primary key default gen_random_uuid(),
  from_account uuid not null references public.bank_accounts(id) on delete cascade,
  to_account   uuid not null references public.bank_accounts(id) on delete cascade,
  amount       numeric(20,2) not null check (amount > 0),
  memo         text check (char_length(memo) <= 140),
  -- pending: waiting to leave the sender · sent: waiting to arrive
  status       text not null default 'pending'
               check (status in ('pending', 'sent', 'done', 'failed', 'cancelled')),
  note         text,
  created_by   uuid references public.profiles(id) on delete set null,
  story_at     timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  finished_at  timestamptz,
  check (from_account <> to_account)
);

create table if not exists public.bank_orders (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid not null references public.bank_accounts(id) on delete cascade,
  transfer_id  uuid references public.bank_transfers(id) on delete cascade,
  amount       numeric(20,2) not null check (amount <> 0),
  memo         text check (char_length(memo) <= 140),
  status       text not null default 'waiting'
               check (status in ('waiting', 'done', 'failed', 'cancelled')),
  delivered_at timestamptz,
  created_at   timestamptz not null default now()
);
-- title: what the history calls it. set_to: make the balance exactly this
-- much; the amount is worked out when the order goes to the server.
alter table public.bank_orders add column if not exists title  text check (char_length(title) <= 80);
alter table public.bank_orders add column if not exists set_to numeric(20,2) check (set_to >= 0);
create index if not exists bank_orders_waiting
  on public.bank_orders (account_id) where status = 'waiting';

create table if not exists public.bank_entries (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid not null references public.bank_accounts(id) on delete cascade,
  -- the id the server gave it, so a repeated sync can't record it twice
  source_id    uuid,
  amount       numeric(20,2) not null,                 -- + money in, - money out
  balance_after numeric(20,2),
  kind         text not null default 'other'
               check (kind in ('deposit', 'withdrawal', 'payment', 'transfer', 'admin', 'other')),
  title        text not null check (char_length(title) between 1 and 80),
  memo         text check (char_length(memo) <= 140),
  story_at     timestamptz not null default now(),     -- in-story time
  created_at   timestamptz not null default now(),     -- real time
  unique (account_id, source_id)
);
create index if not exists bank_entries_recent
  on public.bank_entries (account_id, story_at desc, created_at desc);


-- ---------------------------------------------------------------------
--  Who can see what. Players read their own; the GM reads everything.
--  Only history can be written directly, and only by the GM.
-- ---------------------------------------------------------------------

alter table public.bank_servers     enable row level security;
alter table public.bank_server_keys enable row level security;
alter table public.bank_codes       enable row level security;
alter table public.bank_accounts    enable row level security;
alter table public.bank_transfers   enable row level security;
alter table public.bank_orders      enable row level security;
alter table public.bank_entries     enable row level security;

create or replace function public.bank_owns(acc uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bank_accounts
                  where id = acc and profile_id = auth.uid());
$$;

-- Money already promised to transfers or GM withdrawals.
create or replace function public.bank_held(acc uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(-sum(amount), 0) from public.bank_orders
   where account_id = acc and status = 'waiting' and amount < 0 and set_to is null
     and (public.bank_owns(acc) or public.is_admin());
$$;

drop policy if exists bank_servers_read on public.bank_servers;
create policy bank_servers_read on public.bank_servers for select to authenticated
  using (public.is_admin()
         or exists (select 1 from public.bank_accounts a
                     where a.server_id = bank_servers.id and a.profile_id = auth.uid()));

drop policy if exists bank_accounts_read on public.bank_accounts;
create policy bank_accounts_read on public.bank_accounts for select to authenticated
  using (profile_id = auth.uid() or public.is_admin());

drop policy if exists bank_transfers_read on public.bank_transfers;
create policy bank_transfers_read on public.bank_transfers for select to authenticated
  using (public.bank_owns(from_account) or public.is_admin());

drop policy if exists bank_orders_read on public.bank_orders;
create policy bank_orders_read on public.bank_orders for select to authenticated
  using (public.bank_owns(account_id) or public.is_admin());

drop policy if exists bank_entries_read on public.bank_entries;
create policy bank_entries_read on public.bank_entries for select to authenticated
  using (public.bank_owns(account_id) or public.is_admin());

drop policy if exists bank_entries_gm on public.bank_entries;
create policy bank_entries_gm on public.bank_entries for all to authenticated
  using (public.is_admin()) with check (public.is_admin());


-- ---------------------------------------------------------------------
--  Helpers (not callable from the browser)
-- ---------------------------------------------------------------------

create or replace function public.bank_hash(t text)
returns text language sql immutable as $$
  select encode(sha256(convert_to(t, 'UTF8')), 'hex');
$$;

-- Codes are typed by hand, so ignore case, spaces and dashes.
create or replace function public.bank_clean(t text)
returns text language sql immutable as $$
  select upper(regexp_replace(coalesce(t, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

create or replace function public.bank_now()
returns timestamptz language plpgsql stable security definer set search_path = public as $$
begin
  if to_regprocedure('public.story_now()') is not null then return public.story_now(); end if;
  return now();
end;
$$;

create or replace function public.bank_name(acc uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(p.username, a.mc_name) from public.bank_accounts a
    left join public.profiles p on p.id = a.profile_id where a.id = acc;
$$;

create or replace function public.bank_notify(acc uuid, p_title text, p_body text, p_ref uuid)
returns void language plpgsql security definer set search_path = public as $$
declare who uuid;
begin
  select profile_id into who from public.bank_accounts where id = acc;
  if who is null or to_regprocedure(
       'public.push_notification(uuid,text,text,text,text,text,uuid,text)') is null then
    return;
  end if;
  perform public.push_notification(who, 'bank', 'bank', p_title, p_body,
                                   'bank.html?account=' || acc, p_ref, null);
end;
$$;

create or replace function public.bank_server_for(p_token text)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare sid uuid;
begin
  select server_id into sid from public.bank_server_keys
   where token_hash = public.bank_hash(coalesce(p_token, ''));
  if sid is null then
    raise exception 'This server is no longer linked to the bank. Register it again.';
  end if;
  return sid;
end;
$$;


-- ---------------------------------------------------------------------
--  Called from the app
-- ---------------------------------------------------------------------

-- A one-use code, good for 15 minutes.
--   'server': GM only. Pass p_server to reconnect an existing server.
--   'player': any signed-in player, to link their own Minecraft character.
create or replace function public.bank_make_code(p_kind text, p_server uuid default null)
returns text language plpgsql security definer set search_path = public as $$
declare raw text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if p_kind = 'server' then
    if not public.is_admin() then raise exception 'Only the GM can link a server.'; end if;
  elsif p_kind <> 'player' then
    raise exception 'Unknown kind of code';
  end if;
  delete from public.bank_codes
   where expires_at < now() or (user_id = auth.uid() and kind = p_kind);
  raw := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  insert into public.bank_codes (code_hash, kind, user_id, server_id, expires_at)
  values (public.bank_hash(raw), p_kind, auth.uid(),
          case when p_kind = 'server' then p_server end, now() + interval '15 minutes');
  return substr(raw, 1, 4) || '-' || substr(raw, 5, 4) || '-' || substr(raw, 9, 4);
end;
$$;

-- The people you can send money to from one of your accounts.
create or replace function public.bank_payees(p_from uuid)
returns table (account_id uuid, username text, avatar_url text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.bank_owns(p_from) or public.is_admin()) then
    raise exception 'That is not your account.';
  end if;
  return query
    select a.id, p.username, p.avatar_url
      from public.bank_accounts me
      join public.bank_accounts a on a.server_id = me.server_id and a.id <> me.id
      join public.profiles p on p.id = a.profile_id
     where me.id = p_from
       -- hidden accounts stay hidden, where groups are set up
       and (to_regprocedure('public.profile_visible(uuid)') is null
            or public.bank_visible(p.id))
     order by lower(p.username);
end;
$$;

create or replace function public.bank_visible(uid uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  if to_regprocedure('public.profile_visible(uuid)') is null then return true; end if;
  return public.profile_visible(uid);
end;
$$;

-- Who sent or received a transfer, for the sender's pending list.
create or replace function public.bank_transfer_names()
returns table (transfer_id uuid, to_name text)
language sql stable security definer set search_path = public as $$
  select t.id, public.bank_name(t.to_account) from public.bank_transfers t
   where public.bank_owns(t.from_account) or public.is_admin();
$$;

create or replace function public.bank_transfer(
  p_from uuid, p_to uuid, p_amount numeric, p_memo text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare src public.bank_accounts; dst public.bank_accounts; tid uuid; free numeric;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  -- the lock stops two quick taps spending the same money twice
  select * into src from public.bank_accounts where id = p_from for update;
  if src.id is null or src.profile_id is distinct from auth.uid() then
    raise exception 'That is not your account.';
  end if;
  select * into dst from public.bank_accounts where id = p_to;
  if dst.id is null or dst.server_id <> src.server_id or dst.id = src.id
     or dst.profile_id is null or not public.bank_visible(dst.profile_id) then
    raise exception 'You can''t send money to that account.';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter an amount above zero, with no more than two decimals.';
  end if;
  if not exists (select 1 from public.bank_servers where id = src.server_id and linked) then
    raise exception 'That server is disconnected from the bank.';
  end if;
  free := src.balance - public.bank_held(src.id);
  if p_amount > free then
    raise exception 'You only have % available.', to_char(greatest(free, 0), 'FM999999999999999990.00');
  end if;

  insert into public.bank_transfers (from_account, to_account, amount, memo, created_by, story_at)
  values (src.id, dst.id, p_amount, nullif(btrim(p_memo), ''), auth.uid(), public.bank_now())
  returning id into tid;
  insert into public.bank_orders (account_id, transfer_id, amount, memo)
  values (src.id, tid, -p_amount, nullif(btrim(p_memo), ''));
  return tid;
end;
$$;

-- Only possible before the server has been told to take the money.
create or replace function public.bank_cancel(p_transfer uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.bank_transfers;
begin
  select * into t from public.bank_transfers where id = p_transfer for update;
  if t.id is null or not (public.bank_owns(t.from_account) or public.is_admin()) then
    raise exception 'Transfer not found.';
  end if;
  update public.bank_orders set status = 'cancelled'
   where transfer_id = t.id and status = 'waiting' and amount < 0 and delivered_at is null;
  if not found or t.status <> 'pending' then
    raise exception 'The server already has this transfer, so it can''t be cancelled.';
  end if;
  update public.bank_transfers set status = 'cancelled', finished_at = now() where id = t.id;
end;
$$;

-- GM: really add or remove money. Applied when the player is next online.
create or replace function public.bank_adjust(p_account uuid, p_amount numeric, p_memo text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare oid uuid;
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  if p_amount is null or p_amount = 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter an amount, with no more than two decimals.';
  end if;
  perform 1 from public.bank_accounts where id = p_account for update;
  if not found then raise exception 'Account not found.'; end if;
  insert into public.bank_orders (account_id, amount, memo)
  values (p_account, p_amount, nullif(btrim(p_memo), ''))
  returning id into oid;
  return oid;
end;
$$;

-- GM: withdraw a money change that the server hasn't received yet.
create or replace function public.bank_cancel_adjust(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  update public.bank_orders set status = 'cancelled'
   where id = p_order and transfer_id is null and status = 'waiting' and delivered_at is null;
  if not found then raise exception 'The server already has this change.'; end if;
end;
$$;

-- GM: tie a Minecraft player to a Neo Message account (null unties).
create or replace function public.bank_assign(p_account uuid, p_profile uuid)
returns void language plpgsql security definer set search_path = public as $$
declare sid uuid; before uuid;
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  select server_id, profile_id into sid, before from public.bank_accounts where id = p_account;
  if sid is null then raise exception 'Account not found.'; end if;
  if before is not distinct from p_profile then return; end if;
  -- transfers that haven't left yet belong to the previous owner
  perform public.bank_drop_pending(p_account);
  if p_profile is not null then
    update public.bank_accounts set profile_id = null
     where server_id = sid and profile_id = p_profile;
  end if;
  update public.bank_accounts set profile_id = p_profile where id = p_account;
end;
$$;

create or replace function public.bank_drop_pending(p_account uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  with dropped as (
    update public.bank_orders set status = 'cancelled'
     where account_id = p_account and status = 'waiting' and amount < 0
       and transfer_id is not null and delivered_at is null
    returning transfer_id)
  update public.bank_transfers set status = 'cancelled', finished_at = now()
   where id in (select transfer_id from dropped);
end;
$$;

-- GM: what the server is called in the app.
create or replace function public.bank_rename_server(p_server uuid, p_name text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'Give it a name.'; end if;
  update public.bank_servers set name = left(btrim(p_name), 60) where id = p_server;
end;
$$;

-- GM: cut a server off. Its accounts and history stay.
create or replace function public.bank_disconnect(p_server uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  delete from public.bank_server_keys where server_id = p_server;
  update public.bank_servers set linked = false where id = p_server;
end;
$$;

-- GM: delete a server with all of its accounts and history.
create or replace function public.bank_delete_server(p_server uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  delete from public.bank_servers where id = p_server;
end;
$$;


-- ---------------------------------------------------------------------
--  Called by the Minecraft server
-- ---------------------------------------------------------------------

create or replace function public.bank_server_register(p_code text, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.bank_codes; sid uuid; token text;
begin
  delete from public.bank_codes
   where code_hash = public.bank_hash(public.bank_clean(p_code))
     and kind = 'server' and expires_at > now()
  returning * into c;
  if c.code_hash is null
     or not exists (select 1 from public.profiles where id = c.user_id and is_admin) then
    raise exception 'That code is wrong or has expired. Make a new one in the bank app.';
  end if;

  token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  if c.server_id is not null then
    update public.bank_servers set linked = true, owner_id = c.user_id
     where id = c.server_id returning id into sid;
  end if;
  if sid is null then
    insert into public.bank_servers (owner_id, name)
    values (c.user_id, coalesce(nullif(left(btrim(p_name), 60), ''), 'Minecraft server'))
    returning id into sid;
  end if;
  insert into public.bank_server_keys (server_id, token_hash)
  values (sid, public.bank_hash(token))
  on conflict (server_id) do update set token_hash = excluded.token_hash;
  return jsonb_build_object('server_id', sid, 'token', token);
end;
$$;

-- A player typed their own code in game.
create or replace function public.bank_player_link(
  p_token text, p_code text, p_uuid uuid, p_name text)
returns text language plpgsql security definer set search_path = public as $$
declare sid uuid := public.bank_server_for(p_token); c public.bank_codes; acc uuid; who text;
begin
  delete from public.bank_codes
   where code_hash = public.bank_hash(public.bank_clean(p_code))
     and kind = 'player' and expires_at > now()
  returning * into c;
  if c.code_hash is null then
    raise exception 'That code is wrong or has expired. Make a new one in the bank app.';
  end if;
  insert into public.bank_accounts (server_id, mc_uuid, mc_name)
  values (sid, p_uuid, left(p_name, 40))
  on conflict (server_id, mc_uuid) do update set mc_name = excluded.mc_name
  returning id into acc;
  if (select profile_id from public.bank_accounts where id = acc) is distinct from c.user_id then
    perform public.bank_drop_pending(acc);
    update public.bank_accounts set profile_id = null
     where server_id = sid and profile_id = c.user_id;
    update public.bank_accounts set profile_id = c.user_id where id = acc;
  end if;
  select username into who from public.profiles where id = c.user_id;
  return who;
end;
$$;

-- The regular exchange.
--   p_players  current balances: [{uuid, name, balance, online}]
--   p_entries  balance changes seen in game:
--              [{id, uuid, name, amount, balance_after, kind, title, at}]
--   p_results  what happened to earlier orders: [{order_id, ok, balance_after, note}]
-- Returns the orders to apply to players who are online.
create or replace function public.bank_sync(
  p_token text,
  p_players jsonb default '[]',
  p_entries jsonb default '[]',
  p_results jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  sid uuid := public.bank_server_for(p_token);
  item jsonb; acc uuid; o public.bank_orders; t public.bank_transfers;
  good boolean; after numeric; seen timestamptz; offset_by interval; out_orders jsonb;
begin
  if jsonb_array_length(p_players) > 500 or jsonb_array_length(p_entries) > 500
     or jsonb_array_length(p_results) > 500 then
    raise exception 'Too much in one sync';
  end if;
  update public.bank_servers set last_sync_at = now() where id = sid;
  -- one sync at a time per server
  perform pg_advisory_xact_lock(hashtext(sid::text));

  -- history first, in the order it happened
  offset_by := public.bank_now() - now();
  for item in select * from jsonb_array_elements(p_entries) loop
    insert into public.bank_accounts (server_id, mc_uuid, mc_name, balance)
    values (sid, (item->>'uuid')::uuid, left(coalesce(item->>'name', 'Player'), 40),
            (item->>'balance_after')::numeric)
    on conflict (server_id, mc_uuid) do update set mc_name = excluded.mc_name
    returning id into acc;
    seen := least(coalesce((item->>'at')::timestamptz, now()), now());
    insert into public.bank_entries
      (account_id, source_id, amount, balance_after, kind, title, story_at, created_at)
    values (acc, (item->>'id')::uuid, (item->>'amount')::numeric,
            (item->>'balance_after')::numeric,
            case when item->>'kind' in ('deposit','withdrawal','payment','admin')
                 then item->>'kind' else 'other' end,
            coalesce(nullif(left(item->>'title', 80), ''), 'Balance change'),
            -- on a running story clock, keep the gap since it happened
            case when abs(extract(epoch from offset_by)) < 5 then seen else public.bank_now() end,
            seen)
    on conflict (account_id, source_id) do nothing;
    if found and (item->>'amount')::numeric > 0 and item->>'kind' = 'payment' then
      perform public.bank_notify(acc, 'Money received',
        left(item->>'title', 80), acc);
    end if;
  end loop;

  -- what happened to the orders sent out earlier
  for item in select * from jsonb_array_elements(p_results) loop
    select ord.* into o from public.bank_orders ord
      join public.bank_accounts a on a.id = ord.account_id
     where ord.id = (item->>'order_id')::uuid and a.server_id = sid and ord.status = 'waiting'
       for update of ord;
    continue when o.id is null;          -- already handled
    good := coalesce((item->>'ok')::boolean, false);
    after := (item->>'balance_after')::numeric;
    update public.bank_orders set status = case when good then 'done' else 'failed' end
     where id = o.id;

    if o.set_to is not null and not good then
      -- the balance moved in between, so work it out again next time
      update public.bank_orders set status = 'waiting', delivered_at = null where id = o.id;
      continue;
    end if;

    if o.transfer_id is null then
      if not good and to_regprocedure(
           'public.push_notification(uuid,text,text,text,text,text,uuid,text)') is not null then
        perform public.push_notification(
          (select owner_id from public.bank_servers where id = sid), 'bank', 'bank',
          'Bank change failed',
          left(public.bank_name(o.account_id) || ': ' || coalesce(item->>'note', 'the server refused it'), 140),
          'bank.html', o.id, null);
      end if;
      if good then
        insert into public.bank_entries
          (account_id, source_id, amount, balance_after, kind, title, memo, story_at)
        values (o.account_id, o.id, o.amount, after, 'admin',
                coalesce(o.title, case when o.amount > 0 then 'Bank credit' else 'Bank charge' end),
                o.memo, public.bank_now())
        on conflict (account_id, source_id) do nothing;
        perform public.bank_notify(o.account_id,
          coalesce(o.title, case when o.amount > 0 then 'Bank credit' else 'Bank charge' end),
          case when o.set_to is not null then 'Your balance is now ' || to_char(o.set_to, 'FM999999999999999990.00')
               else to_char(abs(o.amount), 'FM999999999999999990.00') end, o.id);
      end if;
      continue;
    end if;

    select * into t from public.bank_transfers where id = o.transfer_id for update;
    if o.amount < 0 then
      if good then
        update public.bank_transfers set status = 'sent' where id = t.id;
        insert into public.bank_entries
          (account_id, source_id, amount, balance_after, kind, title, memo, story_at)
        values (o.account_id, o.id, o.amount, after, 'transfer',
                left('Transfer to ' || public.bank_name(t.to_account), 80), t.memo, t.story_at)
        on conflict (account_id, source_id) do nothing;
        insert into public.bank_orders (account_id, transfer_id, amount, memo)
        values (t.to_account, t.id, t.amount, t.memo);
      else
        update public.bank_transfers
           set status = 'failed', finished_at = now(),
               note = coalesce(left(item->>'note', 140), 'The server refused it.')
         where id = t.id;
        perform public.bank_notify(o.account_id, 'Transfer failed',
          coalesce(left(item->>'note', 140), 'The server refused it.'), t.id);
      end if;
    elsif good then
      update public.bank_transfers set status = 'done', finished_at = now() where id = t.id;
      insert into public.bank_entries
        (account_id, source_id, amount, balance_after, kind, title, memo, story_at)
      values (o.account_id, o.id, o.amount, after, 'transfer',
              left('Transfer from ' || public.bank_name(t.from_account), 80), t.memo,
              public.bank_now())
      on conflict (account_id, source_id) do nothing;
      perform public.bank_notify(o.account_id,
        left(public.bank_name(t.from_account) || ' sent you money', 80),
        to_char(t.amount, 'FM999999999999999990.00') || coalesce(' · ' || t.memo, ''), t.id);
    else
      -- the money has left the sender, so keep trying to deliver it
      update public.bank_orders set status = 'waiting', delivered_at = null where id = o.id;
    end if;
  end loop;

  -- current balances (players who just left are sent with online: false)
  for item in select * from jsonb_array_elements(p_players) loop
    insert into public.bank_accounts (server_id, mc_uuid, mc_name, balance, balance_at)
    values (sid, (item->>'uuid')::uuid, left(coalesce(item->>'name', 'Player'), 40),
            (item->>'balance')::numeric, now())
    on conflict (server_id, mc_uuid) do update
      set mc_name = excluded.mc_name, balance = excluded.balance, balance_at = now();
  end loop;

  -- Balances being set to an exact amount. Older orders for that account go
  -- first and newer ones wait, so nothing lands on the wrong side of it.
  for o in
    select ord.* from public.bank_orders ord
      join public.bank_accounts a on a.id = ord.account_id
     where a.server_id = sid and ord.status = 'waiting' and ord.set_to is not null
       and a.mc_uuid in (select (x->>'uuid')::uuid from jsonb_array_elements(p_players) x
                          where coalesce((x->>'online')::boolean, true))
       and not exists (select 1 from public.bank_orders old
                        where old.account_id = ord.account_id and old.status = 'waiting'
                          and (old.created_at, old.id) < (ord.created_at, ord.id))
       for update of ord
  loop
    select balance into after from public.bank_accounts where id = o.account_id;
    if after = o.set_to then
      update public.bank_orders set status = 'done', delivered_at = now() where id = o.id;
    else
      update public.bank_orders set amount = o.set_to - after where id = o.id;
    end if;
  end loop;

  -- work for whoever is online
  with due as (
    update public.bank_orders ord set delivered_at = now()
      from public.bank_accounts a
     where a.id = ord.account_id and a.server_id = sid and ord.status = 'waiting'
       and a.mc_uuid in (select (x->>'uuid')::uuid from jsonb_array_elements(p_players) x
                          where coalesce((x->>'online')::boolean, true))
       and not exists (select 1 from public.bank_orders old
                        where old.account_id = ord.account_id and old.status = 'waiting'
                          and (old.created_at, old.id) < (ord.created_at, ord.id)
                          and (old.set_to is not null or ord.set_to is not null))
    returning ord.id, a.mc_uuid, ord.amount, ord.created_at)
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'uuid', mc_uuid, 'amount', amount) order by created_at), '[]')
    into out_orders from due;

  return jsonb_build_object('orders', out_orders);
end;
$$;


-- ---------------------------------------------------------------------
--  Who may call what
-- ---------------------------------------------------------------------

revoke all on function
  public.bank_notify(uuid, text, text, uuid), public.bank_server_for(text),
  public.bank_drop_pending(uuid), public.bank_name(uuid)
  from public, anon, authenticated;

revoke all on function
  public.bank_make_code(text, uuid), public.bank_payees(uuid), public.bank_transfer_names(),
  public.bank_transfer(uuid, uuid, numeric, text), public.bank_cancel(uuid),
  public.bank_adjust(uuid, numeric, text), public.bank_cancel_adjust(uuid),
  public.bank_assign(uuid, uuid), public.bank_disconnect(uuid), public.bank_delete_server(uuid),
  public.bank_rename_server(uuid, text),
  public.bank_owns(uuid), public.bank_held(uuid), public.bank_visible(uuid)
  from public, anon;

grant execute on function
  public.bank_make_code(text, uuid), public.bank_payees(uuid), public.bank_transfer_names(),
  public.bank_transfer(uuid, uuid, numeric, text), public.bank_cancel(uuid),
  public.bank_adjust(uuid, numeric, text), public.bank_cancel_adjust(uuid),
  public.bank_assign(uuid, uuid), public.bank_disconnect(uuid), public.bank_delete_server(uuid),
  public.bank_rename_server(uuid, text),
  public.bank_owns(uuid), public.bank_held(uuid), public.bank_visible(uuid)
  to authenticated;

-- The server has no account of its own; these check its code or token.
grant execute on function
  public.bank_server_register(text, text),
  public.bank_player_link(text, text, uuid, text),
  public.bank_sync(text, jsonb, jsonb, jsonb)
  to anon, authenticated;

-- Live updates in the app
do $$
declare t text;
begin
  foreach t in array array['bank_servers', 'bank_accounts', 'bank_entries',
                           'bank_transfers', 'bank_orders'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null; when undefined_object then null;
    end;
  end loop;
end $$;
