# Chili Bowl Cheat Sheet

Data and import scripts for the Chili Bowl Cheat Sheet site. All tables live in the `chilibowl`
schema inside ShortTrack'N's Supabase project; nothing here touches ShortTrack'N's tables.

## Run the site on your computer

1. Run `supabase/migrations/0005_page_views.sql` in the SQL Editor (safe to run again), then in
   Data API > Exposed tables turn on `driver_years`, `pool_board` and `driver_race_history`.
2. Install Node.js (LTS) from nodejs.org if you don't have it.
3. In this folder, create `.env.local` with the same two lines as `.env`:
   ```
   SUPABASE_URL=https://<your-project>.supabase.co
   SUPABASE_SERVICE_KEY=<service_role key>
   ```
4. `npm install` (first time only), then `npm run dev`, and open http://localhost:3000

The key is only used on the server; it never reaches the browser. Member logins replace it later.

## Load the results (first time)

1. **Create the schema.** Supabase dashboard > SQL Editor > New query > paste the contents of
   `supabase/migrations/0001_chilibowl_results.sql` > Run. Then do the same, in a new query, for
   `0002_prune_stale_rows.sql`. Run them in number order. 0002 is safe to run again.
2. **Expose it to the API.** Project Settings > API > Exposed schemas > add `chilibowl` > Save.
3. **Download the workbook.** In Google Sheets, open `cbresults` > File > Download > Microsoft Excel (.xlsx).
   Save it in this folder as `cbresults.xlsx`.
4. **Add a `.env`** in this folder (never commit it):
   ```
   SUPABASE_URL=https://<your-project>.supabase.co
   SUPABASE_SERVICE_KEY=<service_role key from Project Settings > API>
   ```
5. **Install and check** (PowerShell):
   ```
   python -m pip install openpyxl python-dotenv
   python scripts/import_results.py cbresults.xlsx --dry-run
   ```
   You should see 70 tabs (2015–2026), about 1,330 drivers, 1,427 races, 17,800 results, and 0 new
   problems (27 already accepted, listed in `scripts/accepted_problems.txt`).
6. **Load:** `python scripts/import_results.py cbresults.xlsx`

Re-running is safe: every row has a fixed ID, so a rerun updates rows instead of duplicating them.

## Load the pool groups

Pool groups come from the operator's PDFs, already turned into `data/pool_groups.csv`
(2018–2026, 3,091 placements). Each driver is matched to the results by car number and year first,
then by name, so drivers sharing a name land on the right person.

1. SQL Editor > New query > paste `supabase/migrations/0003_pool_groups.sql` > Run (once).
   Then the same for `0004_pool_alias_cleanup.sql` (safe to run again).
2. Data API > Exposed tables: turn on `pool_groups` and `pool_entries`.
3. Re-run the results import (it picks up the latest name fixes):
   `python scripts/import_results.py cbresults.xlsx`
4. `python scripts/import_pool.py --dry-run`, then `python scripts/import_pool.py`

A new year's PDF gets turned into CSV rows with `scripts/build_pool_csv.py` (needs pdftotext);
ask Claude to do that part.

## Load the entry lists

`cbentries` holds every year's entry list (tabs `26` … `15`). The slash-separated column is split into
owner/team, chassis, engine (builder and make) and sponsors using `data/builders.csv`. Add a line there
when a new chassis or engine builder shows up.

1. SQL Editor: run `supabase/migrations/0007_entries.sql` (once).
2. Data API > Exposed tables: turn on `entries` and `driver_entries`.
3. Download `cbentries` as .xlsx into this folder.
4. `python scripts/import_entries.py cbentries.xlsx cbresults.xlsx --dry-run --report entries_review.txt`
   then the same without `--dry-run`. The report lists entries with no chassis or engine found.

## Teams

Team names that differ only in spelling are grouped automatically. To join different names into one
team (RAMCO, Iron Dome, Iron Dome-Moonshine), use the `teamlinks` tab in cbentries: one row per pair,
`link` = y or n. Direction doesn't matter. Change any answer and re-run to regroup.

1. SQL Editor: run `supabase/migrations/0008_teams.sql` (once).
2. Data API > Exposed tables: turn on `operations`, `team_names`, `team_cars`, `driver_teams`.
3. Download cbentries as .xlsx (the teamlinks tab comes with it), then:
   ```
   py scripts/import_entries.py cbentries.xlsx cbresults.xlsx
   py scripts/import_teams.py cbentries.xlsx
   ```
After changing teamlinks, only `import_teams.py` needs to run again.

`scripts/suggest_team_links.py cbentries.xlsx cbresults.xlsx` writes fresh suggestions to
`data/team_links.csv` (with evidence) for pasting into the teamlinks tab.

## Video links

The `cbvidref` workbook has one tab per year (`26`, `25`, ...). Each row is a race: column A is the night and race
(`Monday Heat 5`, `Thursday Qual 2`, `Saturday A Main`), column B is the timestamped link. Rows with no link are skipped.
On driver pages, a camera icon appears after any race that has a link and opens it in a new tab.

First time only: run `supabase/migrations/0010_videos.sql` in the SQL Editor. Then download cbvidref as .xlsx and:

    py scripts/import_videos.py cbvidref.xlsx --dry-run
    py scripts/import_videos.py cbvidref.xlsx

The dry run lists any row whose race isn't in the results (a typo, or a race on a different night). Each run replaces
all links with what's in the workbook, so add rows and re-run whenever you like.

## Home page views and the Pool metrics

The home page has three views, switched with the tabs under the title: **Saturday** (default), **Prelim** and
**Pool**. The view is part of the address (`/?year=2026&view=pool`), so it can be bookmarked or shared.

- **Prelim** reads straight from the results (the `driver_prelim` view). Nothing to run.
- **Pool** reads `driver_year_metrics`, which `scripts/build_metrics.py` fills. Re-run it after any results or pool
  import (it replaces everything each time):

      py scripts/build_metrics.py --picks "C:\path\to\ChiliBowlPool - Picks/Results" --dry-run
      py scripts/build_metrics.py --picks "C:\path\to\ChiliBowlPool - Picks/Results"

  `--picks` is the folder with the pool's pick-response workbooks (any .xlsx with a year and "Responses" in the name).
  Leave it out to skip the Picked % column.

First time only:
1. Run `supabase/migrations/0011_prelim_and_metrics.sql` in the SQL Editor, then add `driver_prelim` and
   `driver_year_metrics` under Data API > Exposed tables if they don't show up.
2. Add the database connection string to `.env` (the metrics script talks to Postgres directly):
   Supabase > **Connect** > **Session pooler** > copy the URI, put your database password in it, and add
   `SUPABASE_DB_URL=postgresql://...` to `.env`.
3. `py -m pip install psycopg2-binary numpy scipy openpyxl python-dotenv`

Pool points use the 2026 scoring table for every year, so older years are close but not exact.

## Tulsa Shootout

Shootout results live in their own tables and on their own page (`/shootout`), plus a Shootout tab on driver pages.
Drivers are shared with the Chili Bowl: a Chili Bowl driver's Shootout runs attach to his page, and Shootout-only drivers
(mostly kids) get a page with just the Shootout tab. Nothing in the Shootout changes any Chili Bowl number.

`TulsaShootout` has one tab per year, named for the year the Shootout **started** (the late-December start: the race that ran Dec 2025 into Jan 2026 is `2025`). The workbook is the whole record: renaming or deleting a tab and re-importing moves or removes that year. Paste each race straight from MyRacePass, in any order: class line,
`Race 65` or `Race 296 | C1`, the Finish/Start header, the rows, `8 Laps`. Unlabeled races are heats. Before pasting a new
year, set column C to plain text (Format > Number > Plain text) so car numbers like 07 keep their zero.
Junior Sprints are marked as a youth class: shown, never counted in a rating.

1. SQL Editor: run `supabase/migrations/0013_shootout.sql` (safe to run again).
2. Data API > Exposed tables: turn on `shootout_races`, `shootout_results`, `driver_shootout_history`, `shootout_driver_years`.
3. Download `TulsaShootout` as .xlsx into this folder, then:
   `python scripts/import_shootout.py TulsaShootout.xlsx --dry-run --report shootout_review.txt`
   then the same without `--dry-run`. Re-running replaces each year, so fix the sheet and import again any time.

A Shootout name that matches a Chili Bowl driver from another state is kept as a separate driver unless they share a car
number; the report lists each case. To link one anyway, add `Name,Hometown` to `scripts/shootout_same.csv`; to split a
same-state match, add it to `scripts/shootout_separate.csv`. Then re-run.
1. SQL Editor: also run `supabase/migrations/0015_shootout_known_cars.sql` (once; lets the import compare car numbers).
A class the script doesn't recognize stops that race with a message; add its words to `division()` in the script.

### Shootout pool groups

The Shootout page opens on the pool groups (Quadruple Picks plus the four big divisions, six groups each), with each driver's
last four years (the pool year joins once its results are in): furthest main (A, then LCQ, then B), finish, start, pool points and that year's group. Results are a tab.

1. SQL Editor: run `supabase/migrations/0014_shootout_pool.sql` (safe to run again; it also re-locks every function to the service key).
2. Data API > Exposed tables: turn on `shootout_pool_entries` and `shootout_pool_board`. Leave the functions unexposed: the scripts use the service key.
3. Download the pool operator's workbook (e.g. `2027 Tulsa Shootout Pool.xlsx`) into this folder, then
   `py scripts/import_shootout_pool.py "2027 Tulsa Shootout Pool.xlsx" --dry-run`, then the same without `--dry-run`.
   Older years: same layout, one file per year, the year in the file name. The pool operator names files for the year the
   Shootout ends, so pass the start year: `--year 2026` for "2027 Tulsa Shootout Pool.xlsx" (`--remove-year 2027` clears a wrong label).

Pool spellings that don't match anyone are listed with the closest names. Same driver: add `Pool name,Results name` to
`scripts/shootout_pool_names.csv` and run again. Otherwise he's added as a new driver.
Pool points use the 2027 rules sheet (heats and qualifiers 6-1, B Mains 10-1 from 3rd, LCQ 20-13 for 9th-16th, A Main 150-33;
a scratch from a main gets that main's last place). A pool driver who didn't race that year shows No-show.

## Accounts and the sheet builder (premium)

Members sign in (email + password, Supabase Auth) and build pick sheets on the Shootout pool board: the + icon on each driver
marks him out, short-listed or locked (one lock per group), several named sheets per member, colored tags show the other sheets
a driver is locked on, and "My sheets" lists every lock in entry-form order with exposure counts and the pool's
"entries must differ in groups 1-3 and 4-6" check. Premium is granted by email on the Members page (/admin).

Setup, once:
1. SQL Editor: run `supabase/migrations/0016_pick_sheets.sql`. After signing up on the site (step 5), make yourself an admin
   (since 0021, admins are matched by account, so the account must exist first):
   `insert into chilibowl.admins (email, user_id) select lower(email), id from auth.users where email = 'you@example.com';`
2. Authentication > Sign In / Providers: Email on. "Confirm email" is best on, but it needs your own email sender (Authentication >
   SMTP, e.g. Resend's free tier): Supabase's built-in mailer only sends two emails an hour. With it off, someone could sign up
   as an address that hasn't registered yet; 0021 limits the damage (admins by account, shares only to existing accounts).
   Authentication > URL Configuration: leave the Site URL on ShortTrack'N; add this site's exact addresses to Redirect URLs.
3. Data API > Exposed tables: turn on `pick_sheets`, `pick_marks`, `member_access`, `admins`. Leave functions unexposed.
4. Vercel > Settings > Environment Variables (and `.env.local`): `NEXT_PUBLIC_SUPABASE_URL` (same as SUPABASE_URL) and
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` (Project Settings > API Keys: the publishable / anon key, not the service key). Redeploy.
5. Sign up on the site with your admin email, open Members, add friends' emails.

Sharing: run `supabase/migrations/0017_sheet_shares.sql` and expose `pick_sheet_shares`. A sheet's owner can then share it with
another premium member's email to view or edit; it shows up in their builder and counts in their tags, exposure and rule check.
To remove the feature: `drop table chilibowl.pick_sheet_shares cascade;` (the Share button disappears by itself).

Race notes (/notes): run `supabase/migrations/0018_race_notes.sql` and expose `race_notes`, `note_shares`, `race_catalog`,
`race_lineup`. Members pick a race (Chili Bowl or Shootout), see the lineup in starting order and add notes per driver; notes
also show on the driver's page. "Sharing" on the notes page lets a member share all his notes, read-only, with another member.
Remove with `drop table chilibowl.race_notes, chilibowl.note_shares cascade;`.

Re-running 0014 or 0015 re-locks every function, including the builder's; run 0016, 0017 and 0018 again after them.

### Shootout ratings

`scripts/shootout_ratings.py` rates every Shootout driver per division from every head-to-head (heats and qualifiers count
most, recent years more; Junior Sprints left out). Each driver has an overall level plus a division adjustment that only
grows with real evidence there. The pool board shows **Runs like** per section (the group he'd be in if each section's
drivers were ordered by rating), and the driver's Shootout tab shows his rating and rank per division.

1. SQL Editor: run `supabase/migrations/0019_shootout_ratings.sql`; expose `shootout_ratings` and `shootout_rating_ranks`.
2. `py -m pip install scipy` (once), then `py scripts/shootout_ratings.py` after every Shootout results import.
   `--backtest` shows how well ratings from earlier years predicted each later Shootout.

Backtest (heats and qualifiers, predicting each year from the ones before it): starting spot alone calls about 69% of
head-to-heads; with the ratings about 73-74%, and log loss drops from about 0.60 to 0.52.

## Caching and refreshing the site

Board data (results, pool groups, ratings, driver pages) is cached on Vercel and only re-read from Supabase after
an import, which keeps Supabase egress tiny. Member data (sheets, notes) is always live.

- One-time setup: make a secret with `py -c "import secrets; print(secrets.token_urlsafe(32))"`, add it as
  `REVALIDATE_SECRET` in Vercel (then redeploy) and in your local `.env`, and add `SITE_URL=https://your-domain` to `.env`.
- Every import script refreshes the site when it finishes (not with `--dry-run` or `--pg`).
- Changed data by hand in the SQL Editor? Run `py scripts/refresh_site.py`.

## Security hardening (0021)

Run `supabase/migrations/0021_hardening.sql` once. Admins match by account id, sheets and notes can only be shared with an
email that already has an account, "shared by" and note authors are stamped by the database, member data has size limits,
and the board tables are readable only server-side (the Expose toggles for board tables no longer matter).

## Shootout tracker (0022)

Run `supabase/migrations/0022_shootout_lineups.sql` once. Then on /admin, paste a division's lineups for a night (one
division at a time; a race pasted again replaces the old one). /shootout/tracker shows every race with each member's sheet
tags next to the drivers they locked in that division (Q = a Quad lock), and refreshes itself every minute.

## Shootout live results (0023)

Run `supabase/migrations/0023_shootout_live.sql` once. On /admin, paste races from MyRacePass's unofficial results (class
line, "Race 1 | Heat 1" line, rows; several races at once is fine; a re-pasted race replaces itself). /shootout/live has
**My picks** (pick a sheet: each pick's races with start, finish, passing points and pool points, plus the sheet total)
and **Pool** (every group as a running leaderboard: heat, qualifier and total passing points, pool points, a projected
final total, and Q/A chips with each driver's chance of making the qualifiers and the A Main). Both refresh every minute.
Projections (`lib/projection.ts`) need the division's heat lineups posted in the tracker; they replay this year's format
(top 128 to qualifiers with the four-car invert, top 16 lock in, B/C/D/E/F ladder, LCQ) 600 times from the posted results.

## Off-season switches

- **Hide the Chili Bowl pool board:** Vercel > Settings > Environment Variables: `HIDE_CHILI_BOWL_BOARD` = `1`, redeploy. The home
  page becomes the Shootout and the Chili Bowl link leaves the menu; driver pages keep their Chili Bowl history. Delete it to undo.
- **Make premium free for anyone signed in:** run `supabase/migrations/0020_premium_for_all.sql` once, then
  `update chilibowl.site_settings set value = 'true' where key = 'premium_for_all';` (`'false'` to switch back).

## Fixing names

`scripts/driver_merges.csv` maps a spelling to the name a driver should go by. Add a line, rerun both
imports (results, then pool), and all of that driver's results and pool history move under one name.
Example: `Michael Kofoid,Buddy Kofoid`.

To undo a link, delete its line and rerun both imports: the two drivers separate again, each with his
own history. Nothing else is touched.

`scripts/driver_splits.csv` is the opposite: two different people with the same name, told apart by
hometown, state, or car number (`#87C`). Once a name is split, every version of him needs a line, including the one who keeps
the plain name:

```
Austin Wood,"Germantown, TN",Austin Wood
Austin Wood,"Sacramento, CA",Austin Wood (MW)
Chris Andrews,OH,Chris Andrews (OH)
Chris Andrews,OK,Chris Andrews (OK)
```

A row matching none of a name's lines is flagged instead of guessed. The import flags a likely case when one name
races two different prelim nights in the same year.

Re-running after a merge or split is safe: rows the latest run no longer produces are removed.

`scripts/skip_races.txt` lists races on the tabs that aren't real races (tab + race name), so the
import leaves them out.

`scripts/accepted_problems.txt` holds problems you've reviewed and accepted, so they stop showing up.

## What's in the database

| Table | Rows (2021–2026) |
| --- | --- |
| events | 6 |
| nights | 36 |
| races | 732 (heats, qualifiers, A–Q features, RoC exhibitions) |
| race_results | 9,285 |
| drivers | 882 with results, 1,134 with pool-only drivers |
| driver_aliases | 885 (+ pool spellings) |

| pool_groups | 333 |
| pool_entries | 3,091 |

`chilibowl.driver_race_history` is a view with one row per driver per race, for driver pages.

Checked against the 26groups tab: all 883 Saturday main/finish/start entries for 2021–2025 match.
