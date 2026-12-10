# Neo Message

A phone-style website for a roleplay community. Players get messaging, email,
a social feed, a calendar, a journal, a student portal, a bank and a few other
apps. One GM runs it all and controls what each player sees.

It's plain HTML, CSS and JavaScript with no build step. Supabase provides the
database, sign-in, realtime updates and a few Edge Functions.

## Apps

Messages and group chats, Neomail, Instagrat, Journal, Calendar, Queree
(search), Flight Portal (with sign-ups), MyTime, Bank of Ryton, NPC Studio and
the GM Desk. Each is a page in the repo root with its code in `js/`.

## Running your own

1. Create a Supabase project.
2. Run `sql/schema.sql` in the SQL Editor, then the other files in `sql/` for
   the apps you want. The comment at the top of each file says what it needs
   and whether it's safe to re-run.
3. Put your project URL and anon (publishable) key in `js/config.js`. Never put
   the `service_role` key anywhere in this repo.
4. Serve the folder as a static site. This one runs on GitHub Pages.
5. Deploy the functions in `supabase/functions/` from the Supabase dashboard if
   you use them (Discord posts, view as a player, game sign-in).

The rest of the setup notes, one section per feature, are in
[docs/GUIDE.md](docs/GUIDE.md).

## Layout

| Folder | Contents |
|---|---|
| `js/`, `css/` | The site's code and styles |
| `sql/` | Database setup, one file per feature |
| `supabase/functions/` | Edge Functions |
| `assets/` | Images, fonts and sounds |
| `docs/` | The guide |
