/** The ranking list and album popup numbers, against a scratch database on the local Docker Postgres. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import pg from "pg";

// The site's own module. It has its own type check in web/, so its path is kept
// out of this one's sight.
const module: string = "../web/src/lib/server/album-detail.ts";
const { loadAlbums } = await import(module);

const SERVER = "postgresql://postgres:postgres@localhost:5432";
const DB = "album_detail_test";
let db: pg.Pool;

before(async () => {
  const admin = new pg.Client({ connectionString: `${SERVER}/postgres` });
  await admin.connect();
  await admin.query(`drop database if exists ${DB} with (force)`);
  await admin.query(`create database ${DB} template template0 lc_collate 'C.UTF-8' lc_ctype 'C.UTF-8'`);
  await admin.end();
  db = new pg.Pool({ connectionString: `${SERVER}/${DB}`, options: "-c search_path=public" });
  for (const f of readdirSync("migrations").sort())
    if (!f.startsWith("006")) await db.query(readFileSync(`migrations/${f}`, "utf8"));
});
after(() => db.end());
beforeEach(async () => {
  await db.query("truncate yearly_album_minutes, plays, track_artists, tracks, albums, artists, reviews, review_albums, songs, edition_overrides cascade");
  await db.query("insert into artists (id, uri, name) values ('A', 'A', 'A')");
});

const album = async (id: string, name: string, date: string, tracks: [uri: string, title: string][], total = tracks.length) => {
  await db.query(
    `insert into albums (id, uri, name, release_date, primary_artist_id, total_tracks, album_type)
     values ($1, $1, $2, $3, 'A', $4, $5)`,
    [id, name, date, total, total > 1 ? "album" : "single"],
  );
  for (const [i, [uri, title]] of tracks.entries()) {
    await db.query(
      `insert into tracks (uri, id, name, album_id, duration_ms, disc_number, track_number) values ($1, $1, $2, $3, 180000, 1, $4)`,
      [uri, title, id, i + 1],
    );
    await db.query("insert into track_artists values ($1, 'A')", [uri]);
  }
};
const play = (uri: string, n: number, at = "2020-06-10T12:00:00Z") =>
  db.query(
    `insert into plays (track_uri, track_name, played_at, ms_played, source)
     select $1, $1, $3::timestamptz + i * interval '1 minute', 60000, 'export' from generate_series(1, $2::int) i`,
    [uri, n, at],
  );
const rate = (id: string, rating: number, top: string[] = []) =>
  db.query("with r as (insert into reviews (rating, date_rated, top_songs) values ($2, '2024-01-01', $3) returning id) insert into review_albums select $1, id, 0, 'lead' from r", [id, rating, top]);
const regroup = () => db.query("select rebuild_songs()");
const one = async (id: string) => (await loadAlbums(db, id))[0];

const SONGS = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"];
/** The brief's example: original 1,000 minutes, 200 more on songs only the deluxe has. */
async function example(): Promise<void> {
  await album("single", "One", "2020-01-01", [["s1", "One"]]);
  await album("lp", "Record", "2020-05-01", SONGS.map((s, i) => [`o${i + 1}`, s]));
  await album("dx", "Record (Deluxe)", "2021-05-01", [...SONGS, "Bonus", "Extra"].map((s, i) => [`d${i + 1}`, s]));
  await play("s1", 100, "2020-01-10T12:00:00Z");
  await play("o1", 300, "2020-06-10T12:00:00Z");
  await play("d2", 600, "2021-06-10T12:00:00Z");
  await play("d9", 200, "2021-07-10T12:00:00Z");
}

test("a rated original shows 1,000, and nothing extra", async () => {
  await example();
  await rate("lp", 8);
  await regroup();
  const [a, ...rest] = await loadAlbums(db);
  assert.equal(rest.length, 0);
  assert.equal(a.total_minutes, 1000);
  assert.equal(a.lifetime_minutes, 1000);
  assert.equal(a.tracks[0].plays, 400); // single + album
  assert.ok(a.tracks.every((t: { exclusive: boolean }) => !t.exclusive));
});

test("a rated deluxe ranks with 1,200 and keeps 200 of its own", async () => {
  await example();
  await rate("dx", 9);
  await regroup();
  const [a] = await loadAlbums(db);
  assert.equal(a.total_minutes, 1200);
  assert.equal(a.lifetime_minutes, 200);
  assert.equal(a.tracks.length, 10);
  assert.equal(a.plays, 40); // 1,200 minutes over a 30 minute album
  assert.deepEqual(a.tracks.filter((t: { exclusive: boolean }) => t.exclusive).map((t: { name: string }) => t.name), ["Bonus", "Extra"]);
  assert.deepEqual(a, await one("dx")); // ranking page and popup agree
});

test("an unrated edition is offered with the rated one", async () => {
  await example();
  await rate("lp", 8);
  await regroup();
  const a = await one("dx");
  assert.equal(a.rating, null);
  assert.deepEqual(a.editions, [
    { id: "lp", label: "Original", rating: 8 },
    { id: "dx", label: "Deluxe", rating: null },
  ]);
});

test("first listened: this album's own first play, else the songs' earliest", async () => {
  await example();
  await regroup();
  assert.equal((await one("lp")).first_listened, "2020-06-10");
  assert.equal((await one("dx")).first_listened, "2021-06-10");
  await db.query("delete from plays where track_uri like 'o%'");
  assert.equal((await one("lp")).first_listened, "2020-01-10");
});

test("an edition with the same songs is hidden unless it is rated", async () => {
  const songs = (p: string): [string, string][] => SONGS.map((s, i) => [`${p}${i}`, s]);
  await album("lp", "Record", "2020-05-01", songs("o"));
  await album("an", "Record (Anniversary Edition)", "2022-05-01", songs("a"));
  await play("o1", 5);
  await regroup();
  assert.deepEqual((await one("lp")).editions, []);
  await rate("an", 7);
  await regroup();
  assert.equal((await one("lp")).editions.length, 2);
});

test("exclusive marks wait until the other tracklist is complete", async () => {
  await example();
  await db.query("delete from track_artists where track_uri = 'o8'");
  await db.query("delete from tracks where uri = 'o8'");
  await regroup();
  const a = await one("dx");
  assert.ok(a.tracks.every((t: { exclusive: boolean }) => !t.exclusive));
});

test("copies: any copy's id opens the album, and its picks follow the song", async () => {
  const songs = (p: string): [string, string][] => SONGS.map((s, i) => [`${p}${i}`, s]);
  await album("c1", "Record", "2020-05-01", songs("o"));
  await album("c2", "Record", "2020-06-01", songs("n"));
  await play("o0", 10);
  await play("n0", 5);
  await rate("c1", 8, ["n0"]);
  await regroup();
  const a = await one("c2");
  assert.equal(a.id, "c1");
  assert.equal(a.tracks[0].plays, 15);
  assert.deepEqual(a.top_songs.map((s: { name: string }) => s.name), ["One"]);
  assert.deepEqual(a.editions, []);
});

test("before the first grouping everything still loads; unknown id finds nothing", async () => {
  await example();
  await rate("lp", 8);
  assert.equal((await loadAlbums(db))[0].total_minutes, 300);
  assert.equal((await one("dx")).total_minutes, 800);
  assert.deepEqual(await loadAlbums(db, "nope"), []);
});

/** Two albums sharing one song, reviewed together, plus a deluxe of the back one. */
async function pair(): Promise<void> {
  await album("m", "Mezmerize", "2005-05-01", [["m1", "Intro One"], ["m2", "Both"]]);
  await album("h", "Hypnotize", "2005-11-01", [["h1", "Attack"], ["h2", "Both"], ["h3", "Dreaming"]]);
  await album("hx", "Hypnotize (Deluxe)", "2015-11-01", [["x1", "Attack"], ["x2", "Both"], ["x3", "Dreaming"], ["x4", "Extra"]]);
  await album("solo", "Solo", "2010-01-01", [["s1", "Alone"], ["s2", "Alone Too"]]);
  await play("m1", 10);
  await play("m2", 20);
  await play("h1", 30);
  await play("s1", 50);
  await db.query(`with r as (insert into reviews (rating, date_rated, top_songs, review_notes) values (9, '2024-01-01', '{h1,m1,h3}', 'Both') returning id)
    insert into review_albums select a, id, p, r from r, (values ('m', 0, 'lead'), ('h', 1, 'package'), ('hx', 2, 'edition')) v(a, p, r)`);
  await rate("solo", 7);
  await regroup();
}
const shared = (a: Record<string, unknown>) =>
  Object.fromEntries(["rating", "date_rated", "review_notes", "badges", "top_songs", "showcase_rank", "package_minutes"].map((k) => [k, a[k]]));

test("a package is one row, ranked by both albums with shared songs counted once", async () => {
  await pair();
  const list = await loadAlbums(db);
  assert.deepEqual(list.map((a: { id: string }) => a.id), ["m", "solo"]);
  const [m, solo] = list;
  assert.equal(m.behind.id, "h");
  assert.equal(m.total_minutes, 30);
  assert.equal(m.package_minutes, 60);
  assert.equal(m.package_length_ms, 5 * 180000);
  assert.deepEqual([solo.behind, solo.package_minutes], [null, 50]);
});

test("either side of a package shows the same review and its own stats", async () => {
  await pair();
  const [m, h] = [await one("m"), await one("h")];
  assert.deepEqual(shared(m), shared(h));
  assert.deepEqual(h.top_songs.map((s: { name: string }) => s.name), ["Attack", "Intro One", "Dreaming"]);
  assert.deepEqual([m.behind.id, h.behind.id], ["h", "m"]);
  assert.deepEqual([m.total_minutes, h.total_minutes], [30, 50]);
  assert.deepEqual([m.tracks.length, h.tracks.length], [2, 3]);
  assert.deepEqual((await loadAlbums(db))[0], m);
});

test("a scored edition keeps its side of the package; an unscored one has none", async () => {
  await pair();
  assert.equal((await one("hx")).behind.id, "m");
  assert.equal((await one("hx")).rating, 9);
  await db.query("delete from review_albums where album_id = 'hx'");
  const hx = await one("hx");
  assert.deepEqual([hx.rating, hx.behind, hx.top_songs, hx.badges], [null, null, [], []]);
});

const badges = (a: { badges: { text: string }[] }) => a.badges.map((b) => b.text);

test("badges: one per year in the top five, rated or not, newest first", async () => {
  for (const id of ["a", "b", "c", "d", "e", "f"]) await album(id, id.toUpperCase(), "2020-01-01", [[`${id}1`, `Song ${id}`], [`${id}2`, `Other ${id}`]]);
  await db.query(`insert into yearly_album_minutes values
    (2023, 'a', 60), (2023, 'b', 50), (2023, 'c', 40), (2023, 'd', 30), (2023, 'e', 20), (2023, 'f', 10),
    (2024, 'f', 0.5), (2024, 'a', 0.4), (2024, 'b', 0)`);
  await rate("a", 10);
  await db.query("update reviews set showcase_rank = 2");
  await regroup();
  assert.deepEqual(badges(await one("a")), ["#2 Ranked All Time", "#2 Most Played of 2024", "#1 Most Played of 2023"]);
  assert.deepEqual(badges(await one("b")), ["#2 Most Played of 2023"]); // no minutes in 2024
  assert.deepEqual(badges(await one("e")), ["#5 Most Played of 2023"]);
  assert.deepEqual(badges(await one("f")), ["#1 Most Played of 2024"]); // sixth in 2023
  assert.deepEqual((await loadAlbums(db))[0], await one("a"));
});

test("badges: a package shares its rank and concerts, but each album has its own years", async () => {
  await pair();
  await db.query("insert into yearly_album_minutes values (2023, 'm', 5), (2023, 'h', 9)");
  await db.query("update reviews set showcase_rank = 1, concert_years = '{2024,2022}' where review_notes = 'Both'");
  assert.deepEqual(badges(await one("m")), ["#1 Ranked All Time", "Saw in concert 2024", "Saw in concert 2022", "#2 Most Played of 2023"]);
  assert.deepEqual(badges(await one("h")), ["#1 Ranked All Time", "Saw in concert 2024", "Saw in concert 2022", "#1 Most Played of 2023"]);
});
