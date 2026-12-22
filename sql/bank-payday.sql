-- =====================================================================
--  Bank of Ryton: allowances, payday and resets
--  Run once in the Supabase SQL Editor, after the newest bank.sql.
--  Safe to run again.
--
--   bank_pay_settings  One row: what each background gets, the payday,
--                      and the last story day that was paid.
--   bank_allowances    What each character gets a week. GM only.
--   bank_paydays       Every payday, so the last one can be undone.
--   bank_resets        Every "set everyone's balance", same reason.
--
--  Paydays follow the story clock (story-clock.sql), not real time.
--  Nothing here pays anyone by itself: the GM presses the button.
-- =====================================================================

create table if not exists public.bank_pay_settings (
  id           boolean primary key default true check (id),
  levels       jsonb not null default
                 '{"struggling": 25, "average": 50, "comfortable": 100, "wealthy": 300}',
  start_amount numeric(20,2) not null default 200 check (start_amount >= 0),
  weekday      int not null default 5 check (weekday between 0 and 6),   -- 0 is Sunday
  max_weeks    int not null default 2 check (max_weeks between 1 and 52),
  tz           text not null default 'America/New_York',
  paid_through date
);
insert into public.bank_pay_settings (id) values (true) on conflict do nothing;

create table if not exists public.bank_allowances (
  account_id uuid primary key references public.bank_accounts(id) on delete cascade,
  level      text not null default 'average'
             check (level in ('struggling', 'average', 'comfortable', 'wealthy', 'custom')),
  amount     numeric(20,2) check (amount >= 0 and amount <= 100000),
  check (level <> 'custom' or amount is not null)
);

create table if not exists public.bank_paydays (
  id           uuid primary key default gen_random_uuid(),
  paid_before  date,
  paid_through date not null,
  weeks        int not null check (weeks >= 0),
  people       int not null default 0,
  total        numeric(20,2) not null default 0,
  created_at   timestamptz not null default now(),
  undone_at    timestamptz
);

create table if not exists public.bank_resets (
  id         uuid primary key default gen_random_uuid(),
  amount     numeric(20,2) not null check (amount >= 0),
  people     int not null default 0,
  created_at timestamptz not null default now(),
  undone_at  timestamptz
);

-- Which payday or reset an order came from.
alter table public.bank_orders add column if not exists batch_id uuid;
create index if not exists bank_orders_batch on public.bank_orders (batch_id) where batch_id is not null;

alter table public.bank_pay_settings enable row level security;
alter table public.bank_allowances   enable row level security;
alter table public.bank_paydays      enable row level security;
alter table public.bank_resets       enable row level security;

do $$
declare t text;
begin
  foreach t in array array['bank_pay_settings', 'bank_allowances'] loop
    execute format('drop policy if exists %I on public.%I', t || '_gm', t);
    execute format('create policy %I on public.%I for all to authenticated
                    using (public.is_admin()) with check (public.is_admin())', t || '_gm', t);
  end loop;
  foreach t in array array['bank_paydays', 'bank_resets'] loop
    execute format('drop policy if exists %I on public.%I', t || '_gm', t);
    execute format('create policy %I on public.%I for select to authenticated
                    using (public.is_admin())', t || '_gm', t);
  end loop;
end $$;


-- ---------------------------------------------------------------------
--  Payday
-- ---------------------------------------------------------------------

-- Where the story is, and how many paydays have gone by since the last one.
create or replace function public.bank_pay_status()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s public.bank_pay_settings; today date; last_due date; due int;
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  select * into s from public.bank_pay_settings;
  today := (public.bank_now() at time zone s.tz)::date;
  last_due := today - ((extract(dow from today)::int - s.weekday + 7) % 7);
  due := case when s.paid_through is null then 0
              else greatest(0, ceil((last_due - s.paid_through) / 7.0)::int) end;
  return jsonb_build_object(
    'today', today, 'last_due', last_due, 'next_due', last_due + 7,
    'paid_through', s.paid_through, 'due', due, 'levels', s.levels,
    'start_amount', s.start_amount, 'weekday', s.weekday, 'max_weeks', s.max_weeks);
end;
$$;

-- Start counting. With p_include_last, the most recent payday is still owed.
create or replace function public.bank_pay_start(p_include_last boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare st jsonb;
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  st := public.bank_pay_status();
  update public.bank_pay_settings
     set paid_through = (st->>'last_due')::date - case when p_include_last then 7 else 0 end
   where paid_through is null;
  if not found then raise exception 'Paydays have already started.'; end if;
end;
$$;

-- Pay everyone on the list. p_was is the last paid day the page was showing,
-- so pressing the button twice, or from two tabs, can't pay twice.
-- p_weeks 0 skips the paydays that have gone by.
create or replace function public.bank_pay_run(
  p_was date, p_weeks int, p_items jsonb default '[]')
returns uuid language plpgsql security definer set search_path = public as $$
declare s public.bank_pay_settings; st jsonb; pid uuid; item jsonb; amt numeric; n int := 0; tot numeric := 0;
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  select * into s from public.bank_pay_settings for update;
  if s.paid_through is null then raise exception 'Start paydays first.'; end if;
  if s.paid_through is distinct from p_was then
    raise exception 'This payday was already handled. Nothing was paid again.';
  end if;
  st := public.bank_pay_status();
  if (st->>'due')::int < 1 then raise exception 'No payday is due.'; end if;
  if p_weeks is null or p_weeks < 0 or p_weeks > (st->>'due')::int then
    raise exception 'Pick between 0 and % weeks.', st->>'due';
  end if;
  if p_weeks > 0 and jsonb_array_length(coalesce(p_items, '[]')) = 0 then
    raise exception 'Nobody is on the list.';
  end if;

  insert into public.bank_paydays (paid_before, paid_through, weeks)
  values (s.paid_through, (st->>'last_due')::date, p_weeks) returning id into pid;

  if p_weeks > 0 then
    for item in select * from jsonb_array_elements(p_items) loop
      amt := (item->>'amount')::numeric;
      if amt is null or amt <= 0 or amt > 1000000 or amt <> round(amt, 2) then
        raise exception 'Every amount must be above zero, with no more than two decimals.';
      end if;
      if exists (select 1 from public.bank_orders
                  where batch_id = pid and account_id = (item->>'account_id')::uuid) then
        raise exception 'Someone is on the list twice.';
      end if;
      insert into public.bank_orders (account_id, amount, title, memo, batch_id)
      select a.id, amt, 'Allowance', case when p_weeks > 1 then p_weeks || ' weeks' end, pid
        from public.bank_accounts a where a.id = (item->>'account_id')::uuid;
      if not found then raise exception 'Account not found.'; end if;
      n := n + 1; tot := tot + amt;
    end loop;
  end if;

  update public.bank_paydays set people = n, total = tot where id = pid;
  update public.bank_pay_settings set paid_through = (st->>'last_due')::date;
  return pid;
end;
$$;

-- Take back the newest payday. Money that already arrived is removed again.
create or replace function public.bank_pay_undo(p_payday uuid)
returns void language plpgsql security definer set search_path = public as $$
declare p public.bank_paydays;
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  perform 1 from public.bank_pay_settings for update;
  select * into p from public.bank_paydays where undone_at is null
   order by created_at desc limit 1 for update;
  if p.id is null or p.id <> p_payday then
    raise exception 'Only the newest payday can be undone.';
  end if;
  update public.bank_orders set status = 'cancelled'
   where batch_id = p.id and status = 'waiting' and delivered_at is null;
  insert into public.bank_orders (account_id, amount, title)
  select account_id, -amount, 'Allowance taken back' from public.bank_orders
   where batch_id = p.id and status in ('done', 'waiting');
  update public.bank_paydays set undone_at = now() where id = p.id;
  update public.bank_pay_settings set paid_through = p.paid_before;
end;
$$;


-- ---------------------------------------------------------------------
--  Setting balances to one amount
-- ---------------------------------------------------------------------

create or replace function public.bank_reset_run(p_amount numeric, p_accounts uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare rid uuid; acc uuid; who text; n int := 0;
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  if p_amount is null or p_amount < 0 or p_amount > 1000000 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter an amount of zero or more, with no more than two decimals.';
  end if;
  if coalesce(cardinality(p_accounts), 0) = 0 then raise exception 'Nobody is picked.'; end if;

  insert into public.bank_resets (amount) values (p_amount) returning id into rid;
  for acc in select distinct unnest(p_accounts) loop
    select mc_name into who from public.bank_accounts where id = acc for update;
    if who is null then raise exception 'Account not found.'; end if;
    if exists (select 1 from public.bank_orders
                where account_id = acc and status = 'waiting' and transfer_id is not null
                  and amount < 0 and delivered_at is not null) then
      raise exception 'A transfer from % is going through right now. Try again in a minute.', who;
    end if;
    -- anything that hasn't reached the server yet is wiped out by the reset
    perform public.bank_drop_pending(acc);
    update public.bank_orders set status = 'cancelled'
     where account_id = acc and status = 'waiting' and transfer_id is null and delivered_at is null;
    -- the amount is a stand-in until the balance is known (bank_sync)
    insert into public.bank_orders (account_id, amount, set_to, title, batch_id, created_at)
    values (acc, 0.01, p_amount, 'Balance set', rid, clock_timestamp());
    n := n + 1;
  end loop;
  update public.bank_resets set people = n where id = rid;
  return rid;
end;
$$;

-- Give back what the newest reset took, or take back what it gave.
-- Anything earned or spent since then is kept.
create or replace function public.bank_reset_undo(p_reset uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.bank_resets;
begin
  if not public.is_admin() then raise exception 'GM only.'; end if;
  select * into r from public.bank_resets where undone_at is null
   order by created_at desc limit 1 for update;
  if r.id is null or r.id <> p_reset then
    raise exception 'Only the newest reset can be undone.';
  end if;
  if exists (select 1 from public.bank_orders
              where batch_id = r.id and status = 'waiting' and delivered_at is not null) then
    raise exception 'The server is still working on this reset. Try again in a minute.';
  end if;
  update public.bank_orders set status = 'cancelled' where batch_id = r.id and status = 'waiting';
  -- a history record means money really moved
  insert into public.bank_orders (account_id, amount, title)
  select o.account_id, -e.amount, 'Balance put back'
    from public.bank_orders o join public.bank_entries e
      on e.account_id = o.account_id and e.source_id = o.id
   where o.batch_id = r.id and o.status = 'done' and e.amount <> 0;
  update public.bank_resets set undone_at = now() where id = r.id;
end;
$$;


-- ---------------------------------------------------------------------
--  Who may call what
-- ---------------------------------------------------------------------

revoke all on function
  public.bank_pay_status(), public.bank_pay_start(boolean),
  public.bank_pay_run(date, int, jsonb), public.bank_pay_undo(uuid),
  public.bank_reset_run(numeric, uuid[]), public.bank_reset_undo(uuid)
  from public, anon;
grant execute on function
  public.bank_pay_status(), public.bank_pay_start(boolean),
  public.bank_pay_run(date, int, jsonb), public.bank_pay_undo(uuid),
  public.bank_reset_run(numeric, uuid[]), public.bank_reset_undo(uuid)
  to authenticated;
