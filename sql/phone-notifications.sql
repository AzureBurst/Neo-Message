-- =====================================================================
--  Phone notifications in Minecraft
--  Run once in the Supabase SQL Editor, after bank.sql and
--  notifications-v2.sql. Safe to run again.
--
--  NeoPhone asks this every time the bank syncs (about every 15 seconds).
--  It answers with the new notifications of every player linked to that
--  server's bank, so the phone in their inventory can ding or buzz.
--
--  It sends only which player, which app, the notification's title (who
--  or what it's from, cut to 40 letters), how many, and when. Never the
--  body, so a message's text never reaches the game, a stream or a
--  screenshot. It changes nothing: nothing is marked read.
--
--  The server signs in with the same token it uses for bank_sync.
-- =====================================================================

create or replace function public.phone_notifications(
  p_token text,
  p_since timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  sid uuid := public.bank_server_for(p_token);
  -- After a long gap, start from the last few minutes rather than replaying old news
  since timestamptz := greatest(coalesce(p_since, now() - interval '1 minute'), now() - interval '10 minutes');
  items jsonb;
begin
  select coalesce(jsonb_agg(x.item order by x.at), '[]'::jsonb) into items
    from (
      select n.created_at as at,
             jsonb_build_object(
               'uuid',  a.mc_uuid,
               'app',   n.app,
               'kind',  n.kind,
               'from',  left(n.title, 40),
               'count', n.count,
               'at',    n.created_at) as item
        from public.notifications n
        join public.bank_accounts a
          on a.profile_id = n.user_id and a.server_id = sid
       where n.created_at > since
         and n.read_at is null
       order by n.created_at
       limit 200
    ) x;
  -- The next call passes back this time, so the game's own clock never matters
  return jsonb_build_object('now', now(), 'items', items);
end;
$$;

revoke all on function public.phone_notifications(text, timestamptz) from public;
grant execute on function public.phone_notifications(text, timestamptz) to anon, authenticated;
