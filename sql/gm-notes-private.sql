-- =====================================================================
--  MyTime: make GM notes on a sheet really private.
--  Players can read their own row in sw_sheets, and that row included
--  gm_notes: the page hid them, but the browser still received them.
--  This moves the notes to sw_gm, which only the GM can read, checks
--  that every note arrived, then removes the old column.
--  Run after mytime.sql. Safe to run more than once.
-- =====================================================================

create table if not exists public.sw_gm (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  notes      text,
  updated_at timestamptz not null default now()
);

alter table public.sw_gm enable row level security;
revoke all on public.sw_gm from anon;
grant select, insert, update, delete on public.sw_gm to authenticated;
drop policy if exists swg_gm on public.sw_gm;
create policy swg_gm on public.sw_gm for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

do $$
declare lost int;
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'sw_sheets'
                    and column_name = 'gm_notes') then
    return;                                    -- already moved
  end if;

  -- Notes already in sw_gm are kept; an old note is added below them.
  execute $q$
    insert into public.sw_gm (user_id, notes)
    select user_id, gm_notes from public.sw_sheets where btrim(coalesce(gm_notes, '')) <> ''
    on conflict (user_id) do update set updated_at = now(), notes = case
      when btrim(coalesce(sw_gm.notes, '')) = '' then excluded.notes
      when position(excluded.notes in sw_gm.notes) > 0 then sw_gm.notes
      else sw_gm.notes || E'\n\n' || excluded.notes end
  $q$;

  execute $q$
    select count(*) from public.sw_sheets s
      left join public.sw_gm g on g.user_id = s.user_id
     where btrim(coalesce(s.gm_notes, '')) <> ''
       and position(s.gm_notes in coalesce(g.notes, '')) = 0
  $q$ into lost;
  if lost > 0 then
    raise exception '% GM notes did not copy across, so nothing was changed.', lost;
  end if;

  alter table public.sw_sheets drop column gm_notes;
end $$;

-- Tell the API about the change straight away.
notify pgrst, 'reload schema';

select count(*) as notes_kept from public.sw_gm where btrim(coalesce(notes, '')) <> '';
