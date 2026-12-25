/** Runs the built rollup script against a scratch database on the local Docker Postgres. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

const SERVER = "postgresql://postgres:postgres@localhost:5432";
const DB = "rollup_test";
let db: Client;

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
beforeEach(() => db.query("truncate plays, track_artists, tracks, albums, artists, songs cascade"));

const rollups = () =>
  spawnSync(process.execPath, ["dist/build-rollups.js"], {
    encoding: "utf8",
    env: { DATABASE_URL: `${SERVER}/${DB}` },
  });
const play = (uri: string, n: number, at: string) =>
  db.query(
    `insert into plays (track_uri, track_name, played_at, ms_played, source)
     select $1, $1, $3::timestamptz + i * interval '1 minute', 60000, 'export' from generate_series(1, $2::int) i`,
    [uri, n, at],
  );
const rows = async (sql: string) => (await db.query(sql)).rows;
const albums = () => rows("select year, album_id, minutes::float m from yearly_album_minutes order by 1, 2");

/** A single from March 2020, the album from May 2020. */
async function singleAndAlbum(): Promise<void> {
  await db.query("insert into artists (id, uri, name) values ('A', 'A', 'A'), ('B', 'B', 'B')");
  await db.query(`insert into albums (id, uri, name, primary_artist_id, total_tracks, album_type, release_date) values
    ('sg', 'sg', 'Song', 'A', 1, 'single', '2020-03-01'), ('lp', 'lp', 'LP', 'A', 9, 'album', '2020-05-01')`);
  await db.query(`insert into tracks (uri, id, name, album_id, duration_ms, disc_number, track_number) values
    ('s', 's', 'Song', 'sg', 180000, 1, 1), ('a', 'a', 'Song', 'lp', 181000, 1, 1)`);
  await db.query("insert into track_artists values ('s', 'A'), ('a', 'A')");
  await play("s", 40, "2020-03-10T12:00:00Z");
  await play("a", 5, "2020-06-10T12:00:00Z");
}

test("album minutes go to the home album, in the year and month they were played", async () => {
  await singleAndAlbum();
  await play("s", 2, "2020-01-01T03:00:00Z"); // still 2019 in New York
  assert.equal(rollups().status, 0);
  assert.deepEqual(await albums(), [
    { year: 2019, album_id: "lp", m: 2 },
    { year: 2020, album_id: "lp", m: 45 },
  ]);
  assert.deepEqual(await rows("select sum(minutes)::float m from daily_minutes"), [{ m: 47 }]);
  assert.deepEqual(await rows("select month, minutes::float m from monthly_artist_minutes where year = 2020 order by 1"), [
    { month: 3, m: 40 },
    { month: 6, m: 5 },
  ]);
});

test("discovery counts songs, and a play without metadata is its own song", async () => {
  await singleAndAlbum();
  await play("unknown", 1, "2020-06-11T12:00:00Z");
  assert.equal(rollups().status, 0);
  assert.deepEqual(await rows("select month, new_count n, repeat_count r from monthly_discovery where entity_type = 'track' order by 1"), [
    { month: 3, n: 1, r: 0 },
    { month: 6, n: 1, r: 1 }, // new: unknown; repeat: Song, first heard as the single
  ]);
  assert.deepEqual(await rows("select sum(minutes)::float m from daily_minutes"), [{ m: 46 }]);
});

test("merging across artists leaves artist minutes alone", async () => {
  await singleAndAlbum();
  await db.query("update track_artists set artist_id = 'B' where track_uri = 's'");
  const artists = "select artist_id a, sum(minutes)::float m from monthly_artist_minutes group by 1 order by 1";
  rollups();
  assert.deepEqual(await rows(artists), [{ a: "A", m: 5 }, { a: "B", m: 40 }]);
  await db.query("insert into song_overrides values ('s', 'a')");
  rollups();
  assert.deepEqual(await rows(artists), [{ a: "A", m: 5 }, { a: "B", m: 40 }]);
  assert.deepEqual(await albums(), [{ year: 2020, album_id: "lp", m: 45 }]);
  await db.query("delete from song_overrides");
});

test("if grouping fails, the rollups still rebuild on the last good grouping", async () => {
  await singleAndAlbum();
  assert.equal(rollups().status, 0);
  await play("s", 3, "2020-07-01T12:00:00Z");
  await db.query("alter function rebuild_songs() rename to rebuild_songs_off");
  const r = rollups();
  await db.query("alter function rebuild_songs_off() rename to rebuild_songs");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /song grouping failed/);
  assert.deepEqual(await albums(), [{ year: 2020, album_id: "lp", m: 48 }]);
});
