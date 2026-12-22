# Neo Message guide

Setup notes and how each part works. Newest features are mostly toward the end.

## Changing the colors

Every color lives at the top of `css/neo.css` under `:root`. The two that
matter most:

```css
--signal: #FF7A3D;   /* the network: status bar, admin chrome, accents */
--sent:   #2F6BFF;   /* you: your own message bubbles, primary buttons */
```

Change those two and the whole app shifts with them.

## Changing the carrier name

`js/config.js`, the `CARRIER_NAME` value. It's the text next to the signal
bars at the top of every screen. Anything short works — a corp name, a
faction, whatever fits the setting.

## Adding a carrier logo to the status bar

If you want a small graphic next to the signal bars instead of text, drop
your file here as `carrier.svg` and edit `mountCarrier()` in `js/supa.js` —
swap the `<span class="carrier-name">` line for:

```js
`<img src="assets/carrier.svg" alt="" class="carrier-logo">`
```

## Look: the Knot theme

The whole phone now uses a street-forum look: chunky rounded cards with
a thick black outline, heavy rounded Rubik type, lime accents on black,
pill-shaped tabs and buttons, and a halftone texture behind everything.
Instagrat's feed is a card wall: each post a tile with its picture, a
like count, the poster's avatar on the seam, and the caption in bold.
Put a headline on the first line of a caption and the rest underneath to
get the "[Notice] Title / snippet" look.

It all lives in one block at the bottom of `css/neo.css` (search for
KNOT THEME) plus the colour variables at the top. Change `--sent` to
re-colour every accent at once.

## B.S. in Field Heroics

Run `sql/flight-heroics.sql` once, after `flight.sql`. It adds the six
core courses, enrols every student in them, and records everyone as a
B.S. in Field Heroics major:

| Code | Course | Credits | Meets |
|---|---|---|---|
| HERO 101 | Hero History | 3 | Mon/Wed/Fri 9:00–10:00 AM |
| MATH 101 | Intro to Math | 3 | Mon/Wed/Fri 10:15–11:15 AM |
| ETHL 110 | Intro to Heroic Ethics and Laws | 3 | Mon/Wed/Fri 11:30 AM–12:30 PM |
| COMM 101 | Communications 101 | 1 | Fri 1:30–2:30 PM |
| RESC 101 | Rescue Training 101 | 3 | Tue/Thu 9:30–11:00 AM |
| SPE 120 | Specialized Physical Education | 2 | Tue/Thu 1:00–2:30 PM |

Term: Fall 2160. 15 credit hours. Lectures are 60 minutes, the two
practical courses 90. Every student's Heroics coordinator is Kaori
Hamasaki.

These are **required** courses: anyone who signs up later is enrolled in
all of them, and gets a student record with the major filled in, the
moment their account is created. Admin accounts are left out so the GM
isn't on the rosters.

Professors start as "Staff" and meeting times and rooms are blank — fill
them in from Admin → the course → Edit course. Tick **Required course**
on any other course to make it mandatory the same way.

Re-running the file never duplicates a course or an enrolment, and never
overwrites a course you've edited.

### Schedule tab

Students get a Mon–Fri timetable built from each course's **Meets**
field, and the portal home shows *Today's classes* for the story date,
marking the one in session. Write meeting times like
`Mon/Wed/Fri 9:00–10:00 AM` or `Tue/Thu 1:00–2:30 PM`; separate
different patterns with a semicolon (`Mon 9:00–10:00 AM; Fri 1:00–3:00 PM`).
Change a course's meeting time and the timetable follows.

### Heroics coordinator

Shown on each student's ID card and record. Set it for everyone at once
from Admin → Student records → *Set for all*, or per student in their
record.

## Queree (search engine)

Run `sql/queree.sql` once in the Supabase SQL Editor.

Players type anything into Queree. Each search opens as a tab (close
them with ✕; History keeps everything) and lands in your **inbox** (✉ in
the Queree header, admin only) with a notification. Answer with any mix of:

- **Wiki article** — Heropedia look. `## Heading` makes sections (and a
  contents box), `- ` makes bullets, `**bold**`, `*italic*`, and
  `[[Some Topic]]` makes a link that runs a new search when tapped. The
  infobox takes one `Label: Value` per line plus an optional image.
- **Forum thread** — imageboard look. Separate posts with a line of
  `---`; start a post with `Name: someone` to sign it; `>` lines go green.
- **Plain answer** — just you, in a Queree answer card.
- **Image** — upload or paste an image with a caption.

The player's tab updates live and they get a notification.

**Indexed pages** (☷) are articles you write ahead of time with keywords.
They show up instantly in any matching search for every player, are
offered as one-tap answers in your inbox, and feed the search
suggestions.

## Time zone

Every player sees the same times — the story clock, message times, the
calendar, due dates — no matter where they live. The app runs on US
Eastern time by default. To use a different zone, add this line to
`js/config.js` (any IANA zone name, e.g. `America/Chicago` or `UTC`):

```js
export const STORY_TZ = 'America/Los_Angeles';
```

## Maintenance mode

As the GM, tap **🚧 Maintenance mode** on the home screen (or the 🚧
button in Messages). Turn it on and every player — whoever signs in, and
anyone already on the site — gets the "Under maintenance" sign over the
whole site, with an optional message underneath, until you turn it off.
You still get in: you see the sign once, press Continue, and a yellow
"Maintenance on" pill stays in the corner as a reminder. No SQL needed.
While maintenance is on, the site sends no Discord DMs for new messages or
notifications (the `notify-discord` function checks the switch). Anything that
happens in that time is not sent afterwards. In-site notifications are still
saved, so players see them when it ends.

To change the sign, replace `assets/maintenance.png`.

## Journal

Run `sql/journal.sql` once in the Supabase SQL Editor.

Players keep a private log of what their character did: a title, the
story date and time (defaults to the story clock), where it happened, an
optional picture and as much text as they like. Drafts save on
their device as they type. Players only ever see their own journal.

As the GM you get two extra tabs: **Players** (every player's journal,
with entry counts) and **Recent** (newest entries from everyone). You get
a notification when someone writes. Open any entry to leave a **GM note**
— it appears under the entry in yellow and notifies the player. Players
can't edit your notes, and you can't edit their writing.

Every entry carries the real-world date and time it was **first saved**
(`created_at`) and **last saved** (`updated_at`). The database sets
these itself, so they can't be faked or changed from the browser. You
see them at the bottom of each entry, and in Supabase you can open the
**journal_log** view for a readable list (player, title, times in US
Eastern, story time, preview).

## Queree preview

In the Queree answer form, **Preview** shows exactly what the player will
get — the result card and the opened page — before you send it.

## Renaming players

Run `sql/admin-rename.sql` once. Then in NeoAdmin → **Accounts**, press ✎
next to a player, type the new name and Save. Because players sign in with
their username, this also moves their sign-in to the new name — they keep
their password, and everything they've made stays with them. Tell them
their new name before their next sign-in.

## Flight sign-ups

Flight Portal → **Sign-ups**. The GM lists dates and times for an event and
players pick one. Run `sql/flight-signups.sql` once (after `flight.sql`).
Times you type are in the site's story time zone; every player sees them in
their own time zone, never the story clock. A player holds one time per event
and can switch or cancel. Each time has a limit (1 unless you set more). The
GM sees who took each time; players only see what is taken.

## Student handbook

Flight Portal → **Handbook** shows the Justice University Student
Handbook with a contents list and search. The text lives in
`js/flight-handbook.js` — edit it there to add or change policies.
Link straight to a chapter with `flight.html?handbook=honor` (ids:
housing, hero, honor, conduct, harassment, academic, health, emergency,
tech, orgs).

## NPC Studio

Run `sql/npc.sql` once in the Supabase SQL Editor (after `admin-rename.sql`
if you want to rename NPCs). Then open **🎭 NPC Studio** from your home
screen (or the 🎭 button in Messages).

- **Inbox** — every conversation that has an NPC in it, newest first, with
  unread counts. Open one and reply **as** any NPC in it; pick who's talking
  from the "As" switch above the message box. You stay signed in as yourself.
  Players texting an NPC send you a notification. "＋ NPC" brings another NPC
  into a conversation.
- **✎ New message** — text any player (or several, for a group) as an NPC.
- **Cast** — your NPCs as cards: name, number, picture, a role and private
  notes only you see, and a colour so you can tell them apart. Create, edit,
  archive (hide) or delete them here.
- **Sign in as** — for using the other apps (Instagrat, Neomail…) as an NPC.
  A bar at the top of every page takes you back to your own account. No
  passwords to keep: the Studio stores and resets them for you.

NPCs live in the database now, so they work from any device. Old puppets
saved in a browser show up in Cast with a **Move into Studio** button, and
**Use an existing account** turns any other account into an NPC. NPCs are
left out of Justice U enrolment, "mail everyone" and the journal's player
list unless you tick "A Justice U student" for them. Players can't see which
accounts are NPCs.

## Overdrive theme

**Hidden for now.** To bring it back, set `OVERDRIVE_AVAILABLE = true` in
`js/theme-boot.js` and remove `hidden` from the ◐ button (`#themeBtn`) in
`home.html`. Devices that had chosen it will pick it up again.

An optional look with more colour and smooth motion: neon haze and a grid
floor, a flowing colour line under each app's header, cards with corner
brackets that lift on hover, views that rise and fade in, lists that
cascade, pop-ups that ease in, light bursts on button presses and icons
that tilt toward the pointer.

Pages stay hidden until they've finished loading (signed in, data fetched,
fonts and visible pictures ready — never more than 3.5 s), then fade in as
one piece, so nothing flashes while a page assembles. Opening an app from
the home screen dims through dark into the app.

Switch it with **◐** on the home screen — it's per device. It lives in
`css/edge.css`, `js/theme-boot.js` and `js/fx.js`.

Animations play on every device by default, even when the computer's own
"reduce motion" setting is on. Anyone who prefers less movement can tap
**Motion: On** on the home screen to switch it to **Calm** (per device).

## Look & feel notes

- **Background:** every theme (Classic and Overdrive) uses the neon haze,
  grid floor and faint scanlines from `css/edge.css`.
- **Neo Message** keeps its own look in every theme, styled after an in-game
  messenger: charcoal gradient backdrop, a rounded dark window, pill-shaped
  thread rows that turn yellow when open, white incoming bubbles and
  colour-filled outgoing ones, plain bold type with no outlines.
- **New messages grow in** from the sender's side (Messages and NPC Studio).
  Opening a thread doesn't replay old ones.

## Group chats

Run `sql/groups.sql` once (it replaces the older `group-admin.sql`).

- **Group info** — tap the chat name at the top of a group: members with
  their numbers and when they joined, the group name and photo, **＋ Add
  people** (from your contacts) and **Leave group**.
- **System lines** — "robin added vale", "kestrel left", "robin renamed the
  group to …" appear as small centred notes. Changes you make as GM are
  worded without your name ("vale was added").
- **Reply / react / pin** — hover a message (or press and hold on a phone)
  for ↩ reply, ☺ react (👍 ❤️ 😂 😮 😢 ❗) and 📌 pin. The pinned message sits
  at the top of the chat; tap it to jump there, ✕ to unpin.
- **@mentions** — type @ in a group to pick a member; they get a
  "mentioned you" notification and see their name highlighted.
- **GM** — in Group info you can stop members adding people or changing the
  name/photo, and "Add or remove anyone" (also 👥 in the header, NeoAdmin →
  Members, and NPC Studio) adds or removes anyone, even in chats you're not in.
- **Deleting accounts** — NeoAdmin → Accounts → 🗑. Type the name to confirm.
  Their chat messages stay (as "Unknown"); everything else they owned goes.
  Admin accounts and your own can't be deleted.

## View as a player

See any page exactly as one player sees it — their contacts, mail,
calendar, grades, what they can and can't find — without signing out.

**One-time setup** (like the Discord function): in Supabase open
**Edge Functions → Deploy a new function → Via editor**, name it
`view-as`, paste in `supabase/functions/view-as/index.ts`, and deploy.
It needs no secrets. Leave "Verify JWT" on.

Then in **Admin → Accounts** press 👁 next to anyone. A new tab opens
signed in as them, with a "Viewing as … · read-only" bar on every page.

- It's a look only: nothing can be sent, saved, ticked, cleared or marked
  read, and they don't show as online. Things you try show "Preview only".
- Your own tabs stay signed in as you. **Exit** (or closing the tab) ends it.
- Only the GM account can open a preview, and never of another GM account.
  Their password and their own sign-ins aren't touched.

## Calendar: repeats and classes

Run `sql/calendar-repeat.sql`. Any entry can then repeat every day, every
week (pick the weekdays, e.g. Mon/Wed/Fri), every 2 weeks or every month,
until an optional end date. Opening one on a day gives **Skip** (just that
day) and **Delete all**.

Flight classes show up on each student's calendar by themselves: every
course they're enrolled in, on the days and times in its **Schedule**
field (e.g. `Mon/Wed 10:00–11:15`), from the active term's start date
(MyTime → GM → term) for the term's number of weeks. Fix a course's
schedule in Flight and every calendar follows. You see a player's classes
when you open their calendar.

## Backups

**Quick copy, any time:** Admin → **Download backup** saves every table
(messages, mail, sheets, grades, posts…) as one `.json` file on your
computer. It doesn't include passwords or the uploaded images themselves.

**Nightly full backup (recommended):** a GitHub Action copies the whole
database every night, locks it with a password, and keeps each night's copy
for 30 days. Set up once:

1. In Supabase, press **Connect** (top of the dashboard) and copy the
   **Session pooler** connection string. Put your database password in
   place of `[YOUR-PASSWORD]`. (Forgot it? Project Settings → Database →
   Reset database password. If the password has symbols like `@` `#` `/`,
   reset it to letters and numbers only.)
2. In GitHub: this repo → **Settings → Secrets and variables → Actions →
   New repository secret**. Add two:
   - `SUPABASE_DB_URL` — the connection string from step 1
   - `BACKUP_PASSPHRASE` — a long password you make up. **Write it down
     somewhere safe**; without it the backups can't be opened.
3. Repo → **Actions → Nightly backup → Run workflow** to make the first
   one now and check it goes green.

To get one: Actions → Nightly backup → pick a night → download the file at
the bottom. It's a `.7z`; open it with 7-Zip (Windows) or Keka / The
Unarchiver (Mac) and type the passphrase. The repo is public, so the
password is what keeps the copy private.

**Restoring** (into the same project after a mistake, or a brand-new one):
in the SQL Editor run the files from the backup in order —
`1-accounts.sql`, `2-public.sql`, `3-account-hooks.sql`,
`4-live-updates.sql`. A brand-new project takes them as they are. To
restore over the same project, the existing tables have to be emptied
first, so get help with that step rather than running the files over live
data.
`5-uploaded-files.txt` lists the uploaded files; the files themselves live
in Supabase Storage and aren't part of the backup.

## MyTime: private GM notes

Run `sql/gm-notes-private.sql`.

Your notes on a character sheet move to their own table, `sw_gm`, that only
the GM can read. Before this, the page hid them but a player's browser still
received them. Until you run it, the notes box in the sheet editor is
read-only. Anything else only the GM should know belongs in `sw_gm` too, never
in `sw_sheets`: players can read every column of their own sheet.

## MyTime: the hero transcript

Run `sql/mytime-hero.sql` (after `mytime.sql`, `dice-v2.sql`,
`mytime-judge-shop.sql` and `gm-notes-private.sql`).

- **The transcript** shows archetype, Style, abilities, Overdrive, Awakening
  Flaw, trackers and Merit. Anything you leave blank doesn't show.
- **✎ Edit sheet** changes the build. **◷ Live state** changes Overdrive,
  this scene's Style and trackers. Wounds and Fatigue use the − + buttons.
  Saving a build never changes the live numbers.
- **Tier and your notes** are under Edit sheet → GM only. Players' browsers
  never receive them.
- **Tier numbers:** GM page → Tier numbers. They drive the warnings and each
  character's Wild Die. They're kept in the database on purpose: this repo is
  public, so don't write them in here.
- **Merit:** ＋ Merit on a transcript. The player sees the amount and reason;
  the private note is yours.
- **Rerolls:** Bennies are tracked in game. After a roll here a player can ask
  for a reroll; you grant or decline it on the GM page.
- **Moving a character over:** ⚡ Quick entry takes a stat block or a character
  builder export.

If you re-run one of the older dice files, run `mytime-hero.sql` again after.

## MyTime: judging free time rolls, and the shop

Run `sql/mytime-judge-shop.sql`.

- **Free time rolls wait for you.** A 1-point roll no longer fills boxes by
  itself. It shows up in **MyTime → GM → Rolls to judge** (and you get a
  notification) with buttons for +2 boxes, +1 box or no boxes and a
  Complication tick. The buttons start on what the dice suggest; the call is
  yours. You can change a decision later from the player's Free Time page.
  Players can ask you for a reroll until you've decided.
- **The shop** is a tab on the transcript, described next.

## MyTime: the Merit shop

Run `sql/mytime-merit-shop.sql` (after `mytime-hero.sql`).

- **Add the standard list** on any transcript's Shop tab fills the shop in one
  go. Edit, hide or remove any offer after, or offer something to one player.
- **An offer has** a price in Merit and what it does when you approve it: raise
  skills or an attribute, a new skill, an Edge, a Level, or nothing automatic.
- **Players** see how much Merit they can spend. Picking holds the Merit until
  you answer.
- **Review** shows what will change and warns you about limits. You can change
  the price, or charge without touching the sheet. Approve spends the Merit
  and updates the sheet together.
- **Undo** on an approved pick gives the Merit back and reverses the change.

## MyTime: the NeoRoll sync

Run `sql/neoroll-sync.sql` (after `bank.sql` and `mytime-hero.sql`).

- **Link it:** MyTime -> GM -> Minecraft -> Link NeoRoll, then type the
  `/nsync register` command it shows in game. Players come from the Bank app's
  links, so nobody links twice.
- **Who owns what:** the website owns the build. Minecraft owns Wounds,
  Fatigue, trackers and Overdrive. If you change one of those here, your change
  wins and goes to Minecraft. Merit adds up from both.
- **Changed in both places:** if a trait was edited here and in game, nothing
  is overwritten. It waits on the GM page for you to pick one.
- The sync hands Tier to the Minecraft server and never to a player.

## GM Desk

Run `sql/gm-tools.sql`. The ☑ button in Messages (or **GM Desk** on the
Admin page) opens `desk.html`:

- **Waiting on you:** free time weeks to review, free time rolls to judge,
  requested rolls to call, shop picks, emails waiting for a reply, unread
  NPC chats, Instagrat posts to approve and Queree searches to answer, each
  with a count, the newest few, and a link straight there. It refreshes by
  itself every minute.
- **Setup check:** every feature, tested against your database, with the
  SQL file to run next to anything marked ✗. Data-only files
  (`npc-roster.sql`, `instagrat-redate-existing.sql`)
  aren't listed. Run them only when you mean to.

## Changing the time on something already sent

Also from `sql/gm-tools.sql`. As the GM:

- **Chat:** hover (or press and hold) a message → 🕓.
- **Neomail:** open the email → 🕓 next to its time. Between two players
  both copies move.
- **Flight:** Admin → course → Announcements → 🕓.
- **Instagrat:** a post's ⋯ → Change date & time (`sql/instagrat-post-time.sql`).
  The feed and profiles are ordered by these dates, so a backdated post
  drops into place.

## Discord: emails and other events

Text messages already DM players on Discord. To also DM them for emails,
judged rolls, shop answers, class summaries, calendar events, grades and
so on:

1. Run `sql/gm-tools.sql` (it adds a small table the function uses).
2. Supabase → **Edge Functions → notify-discord → Code**: replace it with
   `supabase/functions/notify-discord/index.ts` from this repo and
   **Deploy**. (Text messages keep working exactly as before.)
3. Supabase → **Database → Webhooks → Create a new hook**:
   - Name: `discord-notifications`
   - Table: `notifications`, events: **Insert** and **Update**
   - Type: **Supabase Edge Functions**, function: `notify-discord`, POST
   - HTTP header: `x-neo-secret` = the same `NEO_WEBHOOK_SECRET` your
     messages webhook uses.

The DM is a nudge with a link, never the email's text. Someone already on
the site isn't DMed, and the same thing won't DM more than once every two
minutes. Likes and chat notifications are skipped (chat has its own hook).
The GM Desk setup check shows ✓ once the webhook is in place.

## Neomail v2

Run `sql/mail-v2.sql`. Then:

- **Compose** (everyone) opens a mail-app style window: To, plus Cc and
  Bcc, with names that turn into chips as you pick them. Type a group
  (*Group H Students*, *Faculty*… or, for the GM, *All players* and
  `#tags`) to add everyone in it at once. Players can only add people
  they're allowed to email.
- **The GM's From line**: yourself, any NPC, or any name and address
  (e.g. *JU Registrar <registrar@juniversity.edu>*). Replies to an NPC
  land in your inbox; reply as any NPC on the email.
- **Replies go to everyone on the email.** Bcc people get the email but
  not the replies, unless they reply themselves.
- **Aa** shows formatting: bold, italic, strikethrough, blue, links,
  lists and quotes. **📎 / 🖼** attach files and photos (up to 8, 15 MB each).
- **Forward** (↪ on any email, or the button under it) brings the
  original and its attachments along.
- **Sent**, **Archive** (📥 moves it back to the Inbox), **Bin** (Restore
  or Delete forever), **✉ Mark as unread**, and **Search mail** (subjects,
  people and what's written inside).

## Discord channel posts

Push updates to one channel through your existing Discord bot.

1. Supabase → **Edge Functions → Deploy a new function → Via editor**, name
   it `discord-post`, paste `supabase/functions/discord-post/index.ts`,
   Deploy. It uses the `DISCORD_BOT_TOKEN` secret you already have.
2. In Discord, give the bot **View Channel**, **Send Messages** and
   **Embed Links** in the channel.
3. Copy the channel's ID (Discord Settings → Advanced → Developer Mode,
   then right-click the channel → Copy Channel ID), paste it on the
   **GM Desk → Discord channel**, Save, and press **Send a test**.

Then:
- **Instagrat:** a post's ⋯ → **📣 Post to Discord**: the picture, caption,
  who posted it, its in-story date and time, likes, and a link to the
  post, with an optional message. Changing a post's time has an
  "Also post it to Discord" box too.
- **Story clock:** tick "Announce the new time on Discord" when you change
  it (with an optional note like "One week later…"), or press Post under
  Story time on the GM Desk.
- **Announcements:** title, message, optional picture and link, from the
  GM Desk.

**Replying:** ↩ Reply goes only to whoever sent you the latest email;
↩↩ Reply all goes to everyone on it. You can switch between the two
above the reply box before sending.

## "Students can email" switch

Run `sql/open-email.sql`. Then tick **Students can email** next to anyone
(Admin → Accounts, or in an NPC's editor in the Studio). Every student can
find them in the Neomail directory and the To field and email them,
without their number and without them being a contact. It doesn't let
students add them in Messages. Untick it to close it again.

## NPC mailboxes

Run `sql/npc-mailbox.sql`. Sign in as an NPC (NPC Studio → Sign in as)
and open Neomail: their inbox and Sent show every email they're on,
whether you picked them in From or typed their name, and the emails
sent to them. Replies go out as them, under the same name and address.
Your own GM Neomail still shows all of it as before.

## City feed and the Browser

Run `sql/city-web.sql`. It adds the pages, the feed, the weather and a
picture folder (`web_media`).

- **City feed:** on the home screen, swipe right (or left), or tap the small
  tab on the left edge. As the GM, the bar at the top of the feed has
  **＋ Story**, **＋ Ad** and **☀ Weather & alert**; the ⋯ on a card edits or
  deletes it. Each card can go to everyone or to chosen players and groups,
  and can wait until the story clock reaches a set time. The **GM Desk**
  has the same buttons plus a list of every card.
- **Browser app:** opens pages at made-up addresses like
  `juniversity.edu/admissions`. Write `neo://juniversity.edu/admissions` in
  a chat or an email and it becomes a link.
- **Page editor** (`webedit.html`, GM only): drag boxes anywhere on a
  phone-width page. Corners resize, the round handle rotates, and the right
  panel has everything else. Start from a template (Bulletin, Event details,
  News article, Shop, School page, Ad). Pages stay drafts, visible only to
  you, until you switch them to **Live**.
- Page text takes the usual marks plus `{{red|words}}` (also orange, teal,
  lime, pink, navy…), `==highlight==` and `[[boxed words]]`.

## Phone notifications in Minecraft

Run `sql/phone-notifications.sql` once, after `sql/bank.sql`. It's safe to run
again.

- **A linked player's phone in Minecraft** dings or buzzes when a message,
  mail, like, bank payment or any other notification arrives. Players pick
  Ring, Vibrate or Silent on the phone.
- **It shows the app and who it's from,** never what the message says, so
  nothing private shows on a stream or a screenshot.
- **It uses the bank's link.** Only players linked to the bank on that server
  get them, and only while the server is linked. It can take as long as a
  bank sync, about 15 seconds.
- **Inside the phone, the site's own notification sound stays quiet,** so a
  message never dings twice.

## Bank: allowances, payday and resets

Run the newest `sql/bank.sql`, then `sql/bank-payday.sql`. Both are safe to
run again.

- **The Payday tab** in the bank is for the GM only. Give each character a
  weekly allowance: Struggling, Average, Comfortable, Wealthy or your own
  amount. Players can't see each other's, or the list.
- **Paydays follow the story clock,** every Friday unless you change it. The
  tab shows a number when one is due. You can change or leave out anyone, then
  press Pay. Nothing is ever paid by itself.
- **After a time skip** it says how many paydays went by, and you pick how many
  to pay. Moving the clock back never pays a week twice.
- **Offline players** get their money when they next join.
- **Reset balances** sets everyone you pick to one amount. It works with the
  NeoPhone version you already have. Cash that was taken out of an ATM isn't
  touched, so ask players to deposit it first.
- **Undo** works on the newest payday and the newest reset. If someone has
  already spent the money, theirs stays and you get a notification.
