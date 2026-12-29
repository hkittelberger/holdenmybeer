# holdenmybeer

Personal website — [holdenmybeer.me](https://holdenmybeer.me) — plus the
Spotify listening logger that feeds its music section.

> **Status: work in progress.** The **Music** section (album ratings
> catalogue, listening stats, admin) and the **Courses** section (golf map,
> table, wishlist, admin) are built and live. Home / Design / Photos are
> placeholder routes waiting to be filled in.

---

## Stack

| Piece | Tech |
|---|---|
| Website | SvelteKit 2 + Svelte 5 (runes), TypeScript, Tailwind v4 |
| Hosting | Cloudflare Workers (`@sveltejs/adapter-cloudflare`, Workers mode) |
| Database | Neon Postgres — accessed from the edge via `@neondatabase/serverless` (HTTP + WebSocket) |
| Listening logger | Node + `pg`, runs hourly as a GitHub Actions scheduled workflow |
| Data scripts | Node with `--experimental-strip-types` (run `.ts` directly, no build) |

Node **22+** (`--experimental-strip-types`, `--env-file`); the cron runs 22,
local dev is on 24. One repo, two independently-deployed apps — see layout
below.

---

## Repo layout

```
.
├── web/                     SvelteKit site  →  Cloudflare Workers
│   ├── src/routes/          pages (music/, and placeholders for the rest)
│   ├── src/routes/palette.css  every colour on the site  ── see "Colours" below
│   ├── src/lib/design/      shared UI components + formatters
│   ├── src/lib/server/      DB access, auth, Spotify, catalogue writes
│   ├── wrangler.jsonc       Cloudflare Worker config (name, custom domains)
│   └── .env / .dev.vars     local secrets (git-ignored)  ── see web/.env.example
│
├── src/                     the hourly logger  →  GitHub Actions
│   ├── index.ts                 poll recently-played, insert plays, upsert metadata
│   ├── resolve-metadata-cron.ts budgeted Spotify catalogue backfill (drip)
│   ├── build-rollups.ts         regroup songs, then rebuild the 4 stats rollup tables
│   ├── lib/live-metadata.ts     artists/albums/tracks upsert from a play's raw JSON
│   └── lib/spotify.ts           Spotify Client-Credentials API helper (Node)
│
├── scripts/                 one-off data tools (see "Scripts" below)
├── migrations/              numbered SQL, applied in order
├── .github/workflows/       log-plays.yml — the hourly cron
├── docker-compose.yml       local Postgres, for testing the logger offline
└── .env                     logger + scripts secrets (git-ignored)
```

Detailed per-feature build notes are kept in `docs/` locally (not committed).

---

## Environment variables

Three env files, all git-ignored:

| File | Used by | Keys |
|---|---|---|
| `.env` (root) | logger + `scripts/` | `DATABASE_URL`, `DATABASE_URL_CRON`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_REFRESH_TOKEN` |
| `web/.env` | `vite` tooling | `DATABASE_URL`, `ADMIN_PASSWORD`, `ADMIN_SECRET`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` |
| `web/.dev.vars` | the site at runtime under `vite dev` (Cloudflare bindings) | same as `web/.env` |

`web/.env.example` documents the site's set. The Spotify app is one app
used two ways: the logger uses the **Authorization-Code + refresh token**
flow (`SPOTIFY_REFRESH_TOKEN`); the site's admin search uses the same
client id/secret with the **Client Credentials** flow.

In production these are **Cloudflare Worker secrets** (site) and **GitHub
Actions repo secrets** (logger) — not files.

---

## The website (`web/`)

```sh
cd web
npm install
npm run dev          # vite dev server (reads web/.dev.vars for DB + admin creds)
npm run check        # svelte-check — run this before committing
npm run build        # production build into .svelte-kit/cloudflare/
npm run format       # prettier
npm run brand        # redraw icons + share image after a colour change
```

### Colours

Every colour is decided in `web/src/routes/palette.css`, in three steps: four
raw colours, which one does which job, and the shades worked out from those.
The palette is plate 243 of Sanzo Wada's *A Dictionary of Color Combinations*:

| Role | Colour | Used for |
|---|---|---|
| `--role-page` | Ivory Buff `#ebd3a2`, at 38% strength | background, cards |
| `--role-text` | Slate `#34454c` | text, dark buttons, footer |
| `--role-accent` | Raw Sienna `#bb7125` | selected, links, focus, heatmap |
| `--role-second` | Olive Green `#6b7140` | the HK mark, unselected chart bars |

**Building a page:** use the names, never a hex value or a stock Tailwind colour
such as `stone-400`, and the page follows any later palette change by itself.

| For | Use |
|---|---|
| page background, card, input | `bg-paper`, `bg-raised`, `bg-field` |
| borders | `border-border`, `border-border-strong` |
| text, from strong to quiet | `text-ink`, `text-ink-muted`, `text-ink-faint`, `text-ink-faintest` |
| accent text and links | `text-copper` (a darker shade, so small text is readable) |
| accent fill with text on it | `bg-copper text-copper-text` |
| chart bars, selected and not | `bg-copper`, `bg-bar-inactive` |
| shadow | `rgb(from var(--color-shade) r g b / .2)` |

"Copper" is the name of the accent, whatever colour it is at the moment.

**Changing the palette:** edit step 1 or 2 of `palette.css`, then run
`npm run brand` (needs internet). It redraws the tab icon, app icons and share image, and updates
the web manifest and browser bar colour, which can't read CSS. Raise the `?v=`
numbers in `src/app.html` and `src/lib/seo.ts` so browsers fetch the new pictures.

### Deploy

Pushing to `main` deploys by itself: Cloudflare (Workers Builds) builds the site
and puts it on holdenmybeer.me in about two minutes. Don't also deploy by hand:
two deploys at once leave visitors with missing files for a moment.

```sh
cd web
npx wrangler deployments list    # what is live
npx wrangler rollback            # back to the version before
```

First-time / new machine: `npx wrangler login`. Secrets:
`npx wrangler secret put DATABASE_URL` (and `ADMIN_PASSWORD`, `ADMIN_SECRET`,
`SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`).

### Routes

| Route | What |
|---|---|
| `/` `/design` `/photos` | placeholders |
| `/courses` | **Golf courses** — the goal as a golf hole, courses per year, by state and architect, searchable table, wishlist. See [Golf courses](#golf-courses) |
| `/music` | **Album ranking / catalogue** — Top-5 carousel, sortable/filterable table, per-album detail popup (badges, track-time breakdown, review) |
| `/music/stats` | **Listening stats** — minutes by year, top artists/albums/songs, listening heatmap, discovery-rate chart, per-year playlist; artist detail modal |
| `/admin` | the start of both admin areas: golf and music |
| `/admin/golf/…` | golf tools, see [Golf courses](#golf-courses) |
| `/golf-photos/<key>` | course photos and aerial views from R2 |
| `/music/admin` | password gate (shared password, HMAC-signed httpOnly cookie) |
| `/music/admin/edit` | curator tools — add/edit a rating (Spotify search autofill), reorder the Top-5 carousel, set per-year playlist links + Spotify profile URL, review and merge songs, link album editions |

Server code worth knowing:
- `src/lib/server/db.ts` — `q()` for one-shot queries, `withPool()` for
  multi-query routes.
- `src/lib/server/auth.ts` — the admin cookie (`ADMIN_PASSWORD` to unlock,
  `ADMIN_SECRET` signs the cookie; changing the secret logs everyone out).
- `src/lib/server/spotify.ts` — Client-Credentials search/lookup. Note: the
  Spotify app is in Development Mode, so `/v1/playlists/{id}/tracks` is 403
  and batch endpoints are 403 — the code degrades gracefully around this.
- `src/lib/design/tokens.ts` — album cover colours, rating/date formatters, the
  generated-sleeve fallback used when an album has no real cover art.

---

## The listening logger (`src/`)

Polls Spotify `recently-played` every hour (`.github/workflows/log-plays.yml`,
cron `7 * * * *`), inserts new rows into `plays`, upserts artist/album/track
metadata from each row's `raw` JSON, resolves a small budget of older
catalogue tracks (see below), then rebuilds the rollup tables. The
`status.json` commit at the end of every run is the workflow's
anti-auto-disable heartbeat — leave it in.

### Budgeted metadata backfill (`src/resolve-metadata-cron.ts`)

The `raw` JSON only carries metadata for **live** listens. The ~10k tracks
from the historical export have none, and this Spotify app is in
Development Mode — a small rolling-24h catalogue quota, every batch endpoint
403, no individual Extended Quota Mode. So instead of one big run that
trips a ~24h lock, the workflow spends a fixed budget (`METADATA_BUDGET`,
default 120) of `/v1/tracks/{id}` + `/v1/artists/{id}` calls per hourly run,
**most-played tracks first**, spread across the day. It:

- is `continue-on-error` **and** always exits 0 — can't fail the job or
  block the `status.json` commit;
- stops cleanly on a `QUOTA_EXCEEDED` lock or an 8-minute wall-clock
  deadline and resumes next hour (queue = `tracks.uri IS NULL`);
- writes what happened into `status.json` → `metadata`:
  `{ ok, quotaHit, spent, tracks:{resolved,notFound,remaining}, tracklists,
  artists:{resolved,remaining}, note }`;
- only writes the same Spotify-id-keyed rows the live path already writes —
  nothing to reconcile.

Watch `status.json`; if `metadata.quotaHit` stays `false` for a day or two,
bump `METADATA_BUDGET` in the workflow. A 404'd track gets a name-only
`tracks` row so it leaves the queue — `delete from tracks where id is null`
to retry the dead set later.

```sh
npm install
npm run build                # tsc → dist/
npm run dev                  # build + run once against .env DATABASE_URL
npm run rollups              # rebuild rollup tables only (also a workflow step)
```

Test the SQL without touching Neon:

```sh
docker compose up -d postgres
psql "postgresql://postgres:postgres@localhost:5432/spotify_logger" -f migrations/001_create_plays.sql
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/spotify_logger" npm run dev
```

After running the logger locally, `git checkout status.json` — the cron
owns that file.

See [`LOGGER.md`](./LOGGER.md) for the logger's own setup notes (Spotify
auth, the reasoning behind the hourly schedule and dedupe).

---

## Database

Neon Postgres. `DATABASE_URL` (site + scripts) points at the branch that
holds the canonical schema and full history; `DATABASE_URL_CRON` is the
older bare-`plays` branch the hourly logger originally wrote to. Exact
connection strings live in the git-ignored env files.

### Migrations

Numbered SQL in `migrations/`, applied **in order**, each idempotent-ish
and wrapped in a transaction with `set search_path = public`:

```sh
psql "$DATABASE_URL" -f migrations/0XX_name.sql
```

- `001` old logger table · `002–005` canonical schema + `plays` migration +
  rollup tables · `006` sets `search_path` on the role · `007` rating scale
  (0–10, half steps) + cover-colour columns · `008` track/disc numbers ·
  `009` album totals · `010` settings + per-year playlists · `011` playlist
  track snapshots · `015` song merging and album editions (013
  and 014 were used by reverted work). After `015`, run
  `select rebuild_songs();` once · `016` album packages: copies
  `album_ratings` into `reviews` and `review_albums`, and points
  `rebuild_songs()` at them (if `015` is ever run again, repeat the last block
  of `016`).

### Tables at a glance

`plays` (every listen, `source` = `export` | `live`) · `artists` `albums`
`tracks` `track_artists` (metadata) · `reviews` (curator input:
rating, date, top-3 songs, review, Top-5 slot) `review_albums` (which albums a
review covers) · `album_ratings` (the ratings as they were before `016`; an
unused backup) · `settings`
`year_playlists` `year_playlist_tracks` · rollups: `daily_minutes`
`monthly_artist_minutes` `yearly_album_minutes` `monthly_discovery` · song
merging: `songs` `song_reviews` (derived) `song_overrides`
`edition_overrides` (your decisions) · golf: `golf_courses`
`golf_architects` `golf_course_architects` (co-designers each get the credit)
`golf_milestones` `golf_wishlist_picks` `golf_ranking_editions`
`golf_ranking_entries` (each Golf Digest list as printed; current, best and
former ranks are worked out from these) `golf_imports` (what the import last
wrote) `golf_lookup_cache` (saved course searches).

Counted-play rule everywhere: `source = 'live' OR ms_played >= 30000`.
All time bucketing is **America/New_York**.

### Song merging and album editions

The same song counts once, whichever release it was played from. `plays` is
never changed: merging only changes how plays are grouped. All the rules live
in one database function, `rebuild_songs()` (migration `015`), which the hourly
job calls before the rollups and the admin page calls after every decision.

| Where | What |
|---|---|
| `tracks.song_key` | the song a track belongs to (derived) |
| `songs` | one row per song: name, artist and its one home album (derived) |
| `albums.canonical_id` | the release that stands for the album when there are copies (derived) |
| `albums.family_key` | the base edition (derived) |
| `song_reviews` | uncertain matches waiting for a decision (derived) |
| `song_overrides`, `edition_overrides` | manual decisions; the only rows here that can't be rebuilt |

**When two tracks merge by themselves:** same lead artist, same title (ignoring
case, punctuation, and remaster and guest tags), same guest credits, and
lengths within 2 seconds. "Live", "Remix" and "Taylor's Version" are part of
the title, so those stay separate. Same title but a different length, different
guest credits, or a common title such as "Intro" goes to the review list.

**Albums:** two releases with the same name and nearly the same tracks are one
album, shown as the rated copy, otherwise the later one. A deluxe or director's
cut is a separate edition, credited only with the songs the base doesn't have.
Every song has one home album, and all its minutes go there.

**Undoing a merge:** at `/music/admin/edit`,

- search for the song under **Merging → Merged songs** and choose **Split these two**, or with
  more than two versions, **Remove from this song** on the one that doesn't
  belong. It won't merge again by itself.
- under **Merging → Undo a past change**, **Undo** returns a manual decision to automatic
  matching.

Popups and Top Songs follow right away, apart from a few minutes of caching. The
charts and Top Albums update on the next hourly run.

To undo everything by hand: `delete from song_overrides; delete from
edition_overrides; select rebuild_songs();`

`npm run test:songs` tests all of this, and album packages, against scratch databases on the local
Docker Postgres.

### Album packages

One review can cover several albums, so a pair such as *Mezmerize* and
*Hypnotize* shares one score, one review, one set of top songs and one Top 5
slot. Nothing is copied: `reviews` holds the review, `review_albums` links the
albums to it, and an album can be in only one review.

| `role` | `position` | What |
|---|---|---|
| `lead` | 0 | the album in front; its release date is used in the ranking |
| `package` | 1 | the album behind it |
| `edition` | after those | another edition of either that gets the same score |

- **Ranking, carousel:** one entry per review. A
  package counts both albums' minutes, each song once. Editions add nothing.
- **Popup:** shows the open album's own stats with the shared review. The back
  cover switches albums; the small buttons switch editions.
- **Badges:** "#1 Ranked All Time" is the review's place in the Top five wheel.
  "#2 Most Played of 2024" is the album's own place in that year's Top Albums,
  rated or not, one badge per year it made the top five.
  "Saw in concert 2024" is added by hand in the rating form (`reviews.concert_years`), with
  every year in one badge. The artist popup shows it too, from all their reviews.
- **Stats:** Top Albums keeps the albums apart. "Albums rated" and the mean
  score count reviews.

Everything is set in the rating form at `/music/admin/edit`: **Package with
another album** in the album's ⋯ menu, and **Also apply this score to** when the album has other
editions. If an album already has a review, the form shows it and asks before
replacing it. Taking an album out of a package leaves the review with the lead
and clears top songs that were only on the other album.

The database allows more than two albums in a package; the site shows two.
Reads are in `web/src/lib/server/album-detail.ts`, writes in `reviews.ts`.

### Golf courses

Tables: `migrations/018_golf.sql` and `019_golf_admin.sql`, which only add.

**The public page** is `/courses`. One query loads everything
(`web/src/lib/server/golf-public.ts`) and the browser filters it. Every number
is worked out from the tables, so a course added in admin shows up on reload.

- The day played, the private note and `location_source` must never reach the
  browser. The query names each field it sends, and `npm run test:golf` checks it.
- One `Filters` object (`web/src/lib/golf/filters.svelte.ts`) drives the search
  bars, chart, boards and table, and is kept in the address. The page makes it;
  never put one in a module, where the server would share it between visitors.
- The top 10 shows "Still being picked" until all ten places are filled.
- The hole is drawn in `HoleDesktop.svelte` and `HolePhone.svelte`. After changing
  its line, run `node scripts/hole-points.mjs` in `web/`.
- The map is `CourseMap.svelte` (MapLibre 6, no tile server). It loads itself when
  it is 600px from the screen. `load-map.ts` is the one place MapLibre is loaded.
  `pins.ts` decides which pins join into a group. At the closest zoom nothing
  groups, because some clubs are closer together than a pin is wide.
- A pin, a table row and a search suggestion all call `filters.open()`. The map
  zooms there and `CoursePopup.svelte` shows it: my photo, else the aerial, else
  the state's outline. Pictures load only when their popup opens.
- `YearPlayback.svelte` plays the years. It leaves the filters alone, and any
  filter ends it. The wishlist's pins (`filters.wishlist`) are off by default;
  courses without a position are left out, and `/admin/golf/rankings` counts them.
- If the map can't load, `MapFailed.svelte` takes its place and rows open in the
  list. "Try again" reloads the page when MapLibre itself didn't arrive, because
  browsers remember a failed import.
- `us.svg`, the shape shown while loading, comes from `web/scripts/state-shapes.mjs`.
- The map's shapes are in `web/static/map/v1/` and browsers keep them for a year
  (`web/_headers`). To change one, make a new folder and point `MAP_DATA` at it.

**The admin pages.** `/admin` is the start for golf and music.

| Page | What |
|---|---|
| `/admin/golf` | every course, with search and filters for a missing architect or photo |
| `/admin/golf/add`, `/admin/golf/<id>` | one form: look a course up, or paste its coordinates when OpenStreetMap lacks it. The date is the first time I played it |
| `/admin/golf/top-10` | drag or use the arrows. The public page needs all ten |
| `/admin/golf/milestones` | which course was number 1, 50, 100 and 200 |
| `/admin/golf/wishlist` | my own picks |
| `/admin/golf/rankings` | Golf Digest's lists, and positions for the unplayed courses on them |

Apart from `golf-public.ts`, `web/src/lib/server/golf-*.ts` is for admin only.

**Entering a new ranking.** Golf Digest makes a new list about every two years,
and `/admin` says when one is due.

1. At `/admin/golf/rankings`, pick the list (Public or All courses) and check
   the edition, such as `2027-28`.
2. Paste the list: one course a line (`10. Erin Hills, Hartford, WI`), or the
   text copied from Golf Digest's page. All 100 ranks have to be read.
3. Press "Match to my courses", answer the unsure ones and save. "Played it?"
   under "Not played yet" picks a match it missed.
4. Press "Find positions" for the new courses, and paste coordinates for the
   ones it can't find.

Older editions are kept for the Best and Former badges, so don't delete them. A
course added later takes its rank by itself when the match is certain.

**Photos and aerials** are files in the R2 bucket `holdenmybeer-golf-photos`
(`GOLF_PHOTOS` in `web/wrangler.jsonc`), served from `/golf-photos/<key>`. Every
upload gets a new key, so they are cached for good. The browser shrinks a photo
and strips its location and time, and the server refuses one that still has
them. Aerials come from the USGS when a US course is saved or its pin moves.

**Running it locally.** `web/.env` may point at the live database, so put a Neon
branch's `DATABASE_URL` in front, which wins. Photos also need `npx wrangler login`
and `GOLF_BUCKET=real`; without it uploads are refused, because the database
would point at files the bucket doesn't have:

```
cd web
DATABASE_URL=postgresql://… GOLF_BUCKET=real npm run dev
```

**The import.** My course list lives in `data/golf/` (git-ignored: the notes are
private). `npm run golf:report` reads it and prints what it found, without a
database. `npm run golf:import -- ep-some-branch-a1b2` writes it to that Neon
branch; `.env` needs a connection string for it. The live database has been the
real copy since 2026-12-29: edit in `/admin/golf`, not by importing.

| File in `data/golf/` | What |
|---|---|
| `courses.csv`, `my-map.kml` | the spreadsheet and the Google My Maps export |
| `corrections.json` | my decisions, by the name exactly as the CSV has it: names, cities, old names, shared clubhouses |
| `positions.csv` | coordinates pasted from Google Maps; these win |
| `architects.csv` | who designed what, with sources. A row with something in "To do" is skipped; clear the cell and import again |
| `osm-cache.json`, `check-map.kml` | written by the script: saved OpenStreetMap answers, and every pin to look at in My Maps |

It can be run again at any time. It only changes values nobody has edited since
the last import, and a course deleted on the site stays deleted.

**The lookup.** `searchCourses()` in `web/src/lib/server/course-lookup.ts` finds a
course by name with OpenStreetMap's Nominatim. Its rules: one request a second,
answers saved (`golf_lookup_cache`), and "© OpenStreetMap contributors" shown
wherever the results are. Another service can replace it by changing that file.

`npm run test:golf` tests the import, the lookup, saving, photos and rankings on
the local Docker Postgres.

### Keeping metadata fresh

The hourly logger already fills `tracks` / `albums` / `artists` /
`track_artists` for **new live listens** from the play's stored `raw` —
including album cover art. It does **not** get: artist profile photos
(`artists.image_url` — not in the recently-played payload, only the
`/v1/artists` API has it) or album accent colours (`accent_1/2`). So after
a run of new listening:

- `npm run colors:extract` — album gradient colours (no API, safe anytime)
- the hourly cron drips through the historical-export backlog on its own
  (see "Budgeted metadata backfill" above); `npm run metadata:resolve` is
  the same work run manually, then `npm run rollups`

---

## Scripts

Run from the repo root; each reads `.env`.

| Command | What |
|---|---|
| `npm run import:history` | one-time: load a Spotify extended-history JSON export into `plays` (`source='export'`, dedupe on `(track_uri, played_at)`) |
| `npm run metadata:resolve` | manual version of the hourly drip — backfill `artists`/`albums`/`tracks` from the Spotify API, most-played first, rate-limited & resumable. `-- --limit N` caps it. Then `npm run rollups`. (`-- --batch` needs Spotify Extended Access, which is org-only — it 403s here.) |
| `npm run colors:extract` | pull the 2-colour accent pair from each album cover (gradient sleeves, album-popup tint). No Spotify API, resumable. Run after new albums appear. |
| `node --experimental-strip-types --env-file=.env scripts/backfill-primary-live.ts` | copy live rows from `DATABASE_URL_CRON` into `DATABASE_URL` (cutover helper; idempotent) |
| `npm run golf:report` / `golf:import` | check or import my golf courses, see [Golf courses](#golf-courses) |
| `npm run rollups` | rebuild all four rollup tables — run after any bulk metadata/plays change |

---

## Adding a new site section (future)

1. `web/src/routes/<section>/+page.svelte` — start from the pattern in
   `web/src/routes/photos/+page.svelte` (uses `Wip.svelte`).
2. Add it to the nav array in `web/src/routes/+layout.svelte`.
3. Take every colour from the names in [Colours](#colours); no hex values.
4. Shared UI goes in `web/src/lib/design/`; anything touching the DB or a
   secret goes in `web/src/lib/server/` (never imported client-side).
5. New tables → a new numbered migration; apply it to the Neon branch.

---

## Known follow-ups

- Replace the placeholder album ratings (`review_notes` starting `SEED —`)
  with real ones via `/music/admin`.
- Point the GitHub Actions `DATABASE_URL` secret at the same Neon branch the
  site reads — **required** for the budgeted metadata backfill to land where
  it's useful (it runs inside the cron).
- Catalogue metadata for the historical export fills in gradually via the
  hourly drip. Watch `status.json` → `metadata`; raise `METADATA_BUDGET` in
  the workflow if `quotaHit` stays `false`.
- **Spotify Extended Quota Mode** would remove the drip entirely (batch
  endpoints, big daily budget) and unlock real per-year playlist tracklists
  on the stats page — but it is **organisation-only**, not available to an
  individual account.
