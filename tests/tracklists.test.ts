/**
 * Runs the built hourly metadata script (dist/resolve-metadata-cron.js) with a
 * fake Spotify against a scratch database on the local Docker Postgres.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

const SERVER = "postgresql://postgres:postgres@localhost:5432";
const DB = "tracklist_test";
let db: Client;
let dir: string;

before(async () => {
  const admin = new Client({ connectionString: `${SERVER}/postgres` });
  await admin.connect();
  await admin.query(`drop database if exists ${DB} with (force)`);
  await admin.query(`create database ${DB} template template0 lc_collate 'C.UTF-8' lc_ctype 'C.UTF-8'`);
  await admin.end();
  db = new Client({ connectionString: `${SERVER}/${DB}` });
  await db.connect();
  for (const f of readdirSync("migrations").sort())
    if (!f.startsWith("006")) await db.query(readFileSync(`migrations/${f}`, "utf8"));
  await db.query("set search_path = public");
});
after(() => db.end());
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "tracklists-"));
  await db.query("truncate plays, track_artists, tracks, albums, artists, songs cascade");
  await db.query("insert into artists (id, uri, name, last_refreshed) values ('A', 'A', 'A', now())");
});

/** An album with one played track. More plays = earlier in the queue. */
async function album(id: string, total: number, plays: number): Promise<void> {
  await db.query("insert into albums (id, uri, name, primary_artist_id, total_tracks) values ($1, $1, $1, 'A', $2)", [id, total]);
  await db.query("insert into tracks (uri, id, name, album_id) values ('spotify:track:' || $1::text || '1', $1, $1, $1)", [id]);
  await db.query("insert into track_artists values ('spotify:track:' || $1::text || '1', 'A')", [id]);
  await db.query(
    `insert into plays (track_uri, track_name, played_at, ms_played, source)
     select 'spotify:track:' || $1::text || '1', $1, now() - i * interval '1 hour', 60000, 'export' from generate_series(1, $2::int) i`,
    [id, plays],
  );
}
interface Status {
  ok: boolean;
  quotaHit: boolean;
  stoppedOn: string;
  spent: number;
  tracks: { notFound: number; remaining: number };
  tracklists: { resolved: number; notFound: number; remaining: number };
  artists: { resolved: number };
}
function run(budget: number, mode = ""): { status: Status; calls: string[] } {
  const r = spawnSync(
    process.execPath,
    ["--import", resolve("tests/fake-spotify.mjs"), resolve("dist/resolve-metadata-cron.js")],
    {
      cwd: dir,
      encoding: "utf8",
      env: {
        DATABASE_URL: `${SERVER}/${DB}`, SPOTIFY_CLIENT_ID: "x", SPOTIFY_CLIENT_SECRET: "x",
        METADATA_BUDGET: String(budget), METADATA_RPS: "1000", FAKE_MODE: mode,
      },
    },
  );
  assert.equal(r.status, 0, r.stderr);
  const log = join(dir, "calls.log");
  const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
  rmSync(log, { force: true });
  return { status: JSON.parse(readFileSync(join(dir, "status.json"), "utf8")).metadata, calls };
}
const count = async (id: string) =>
  Number((await db.query("select count(*) n from tracks where album_id = $1", [id])).rows[0].n);

test("fetches whole albums in one call, most-played first, skipping one-track releases", async () => {
  await album("few", 3, 1);
  await album("many", 3, 9);
  await album("solo", 1, 50);
  const { status, calls } = run(10);
  assert.deepEqual(calls, ["/albums?ids=many,few"]);
  assert.ok(status.ok);
  assert.deepEqual(status.tracklists, { resolved: 2, notFound: 0, remaining: 0 });
  assert.equal(await count("many"), 3);
  const { rows } = await db.query("select album_type, total_duration_ms, tracklist_fetched_at is not null as f from albums where id = 'many'");
  assert.deepEqual(rows, [{ album_type: "album", total_duration_ms: 3000, f: true }]);
  const lead = await db.query("select track_uri, string_agg(artist_id, '+') a from track_artists where track_uri like '%many%' group by 1 order by 1");
  assert.deepEqual(lead.rows.map((r) => r.a), ["A", "Guest", "A"]);
  assert.equal(run(10).calls.length, 0);
});

test("running out of budget is reported as such", async () => {
  for (let i = 0; i < 21; i++) await album(`al${i}`, 3, 1);
  const { status } = run(1);
  assert.equal(status.stoppedOn, "budget");
  assert.deepEqual(status.tracklists, { resolved: 20, notFound: 0, remaining: 1 });
});

test("a folded copy is not fetched", async () => {
  await album("main", 3, 1);
  await album("copy", 3, 9);
  await db.query("update albums set canonical_id = 'main'");
  assert.deepEqual(run(10).calls, ["/albums?ids=main"]);
});

test("a long album follows its pages, and is stored whole or not at all", async () => {
  await album("big", 120, 9);
  await album("few", 3, 1);
  const first = run(2);
  assert.equal(first.status.stoppedOn, "budget");
  assert.equal(await count("big"), 1);
  assert.equal(first.status.tracklists.remaining, 2 - first.status.tracklists.resolved);
  const second = run(10);
  assert.equal(second.status.tracklists.remaining, 0);
  assert.equal(await count("big"), 120);
});

test("falls back to single requests when batches are refused", async () => {
  await album("few", 3, 1);
  await album("many", 3, 9);
  await album("gone", 3, 5);
  const { status, calls } = run(10, "nobatch");
  assert.deepEqual(calls, ["/albums?ids=many,gone,few", "/albums/many", "/albums/gone", "/albums/few"]);
  assert.deepEqual(status.tracklists, { resolved: 2, notFound: 1, remaining: 0 });
  assert.equal(status.spent, 4);
});

test("a quota lock stops cleanly and keeps what was finished", async () => {
  await album("few", 3, 9);
  await album("big", 120, 1);
  const { status } = run(10, "quota2");
  assert.ok(status.ok && status.quotaHit);
  assert.deepEqual(status.tracklists, { resolved: 1, notFound: 0, remaining: 1 });
});

test("one bad album does not hold back its batch, or the artist photos", async () => {
  await album("few", 3, 9);
  await album("bad", 2, 5);
  await album("gone", 3, 1);
  await db.query("update artists set last_refreshed = null");
  const { status } = run(10);
  assert.equal(status.ok, false);
  assert.deepEqual(status.tracklists, { resolved: 1, notFound: 1, remaining: 1 });
  assert.equal(status.artists.resolved, 1);
});

test("a failing album endpoint still exits cleanly and does the photos", async () => {
  await album("few", 3, 9);
  await db.query("update artists set last_refreshed = null");
  const { status } = run(10, "down");
  assert.equal(status.ok, false);
  assert.equal(status.artists.resolved, 1);
});

test("a blank removed track leaves the queue instead of failing every hour", async () => {
  await db.query("insert into plays (track_uri, track_name, played_at, ms_played, source, raw) values ('spotify:track:spam', 'Spam', now(), 1, 'export', '{\"master_metadata_track_name\":\"Spam\"}')");
  const { status, calls } = run(10);
  assert.ok(status.ok);
  assert.deepEqual([status.tracks.notFound, status.tracks.remaining, status.spent, calls.length], [1, 0, 1, 1]);
  const { rows } = await db.query("select name, id from tracks");
  assert.deepEqual(rows, [{ name: "Spam", id: null }]);
});
