/**
 * Tests for migration 015 and rebuild_songs(), against a scratch database on
 * the local Docker Postgres. Never connects anywhere else.
 *
 *   docker compose up -d postgres && npm run test:songs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

const SERVER = "postgresql://postgres:postgres@localhost:5432";
const DB = "song_merge_test";
let db: Client;

before(async () => {
  const admin = new Client({ connectionString: `${SERVER}/postgres` });
  await admin.connect();
  await admin.query(`drop database if exists ${DB} with (force)`);
  // same text settings as the live database
  await admin.query(`create database ${DB} template template0 lc_collate 'C.UTF-8' lc_ctype 'C.UTF-8'`);
  await admin.end();
  db = new Client({ connectionString: `${SERVER}/${DB}` });
  await db.connect();
  for (const f of readdirSync("migrations").sort()) {
    if (f.startsWith("006")) continue; // Neon role setting
    await db.query(readFileSync(`migrations/${f}`, "utf8"));
  }
  await db.query("set search_path = public");
});
after(() => db.end());
beforeEach(() =>
  db.query(`truncate plays, track_artists, tracks, albums, artists, reviews, review_albums, songs,
            song_reviews, song_overrides, edition_overrides cascade`),
);

// ---- fixtures ------------------------------------------------------------------

interface T {
  uri: string;
  title: string;
  ms?: number | null;
  artist?: string;
  pos?: number;
  plays?: number;
}
async function album(
  id: string,
  o: { name?: string; date?: string; type?: string | null; total?: number; artist?: string },
  tracks: T[],
): Promise<void> {
  const artist = o.artist ?? "A";
  const addArtist = (a: string) =>
    db.query("insert into artists (id, uri, name) values ($1, $1, $1) on conflict do nothing", [a]);
  await addArtist(artist);
  await db.query(
    `insert into albums (id, uri, name, release_date, primary_artist_id, total_tracks, album_type)
     values ($1, $1, $2, $3, $4, $5, $6)`,
    [id, o.name ?? id, o.date ?? "2020-01-01", artist, o.total ?? tracks.length, o.type === undefined ? "album" : o.type],
  );
  for (const [i, t] of tracks.entries()) {
    const who = t.artist ?? artist;
    await addArtist(who);
    await db.query(
      `insert into tracks (uri, id, name, album_id, duration_ms, disc_number, track_number)
       values ($1, $1, $2, $3, $4, 1, $5)`,
      [t.uri, t.title, id, t.ms === undefined ? 180_000 : t.ms, t.pos ?? i + 1],
    );
    await db.query("insert into track_artists (track_uri, artist_id) values ($1, $2)", [t.uri, who]);
    if (t.plays) await play(t.uri, t.plays);
  }
}
/** n one-minute plays, a minute apart. */
const play = (uri: string, n: number, from = "2020-03-10T12:00:00Z") =>
  db.query(
    `insert into plays (track_uri, track_name, played_at, ms_played, source)
     select $1, $1, $3::timestamptz + i * interval '1 minute', 60000, 'export' from generate_series(1, $2::int) i`,
    [uri, n, from],
  );
const rebuild = () => db.query("select rebuild_songs()");
const col = async (sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows.map((r) => Object.values(r)[0]);
const keyOf = async (uri: string) => (await col("select song_key from tracks where uri = $1", [uri]))[0];
const same = async (a: string, b: string) => (await keyOf(a)) === (await keyOf(b));
const reviews = async () => (await db.query("select song_key, against_key, reason from song_reviews order by 1")).rows;
const homeOf = async (uri: string) =>
  (await col("select s.home_album_id from tracks t join songs s using (song_key) where t.uri = $1", [uri]))[0];
const canon = async (id: string) => (await col("select canonical_id from albums where id = $1", [id]))[0];
const baseOf = async (id: string) => (await col("select family_key from albums where id = $1", [id]))[0];
const minutes = async (): Promise<Record<string, number>> =>
  Object.fromEntries(
    (
      await db.query(`select s.home_album_id as id, sum(p.ms_played) / 60000.0 as m
        from plays p join tracks t on t.uri = p.track_uri join songs s using (song_key) group by 1`)
    ).rows.map((r) => [r.id, Number(r.m)]),
  );
const range = (n: number, from = 1) => Array.from({ length: n }, (_, i) => i + from);
/** Every test ends with: all plays still counted once, and a rebuild changes nothing. */
async function invariants(): Promise<void> {
  const snap = async () =>
    JSON.stringify([
      (await db.query("select uri, song_key from tracks order by 1")).rows,
      (await db.query("select id, canonical_id, family_key from albums order by 1")).rows,
      (await db.query("select * from songs order by 1")).rows,
      await reviews(),
    ]);
  const first = await snap();
  await rebuild();
  assert.equal(await snap(), first, "a second rebuild changed something");
  const [total] = await col("select coalesce(sum(ms_played), 0) / 60000.0 from plays");
  assert.equal(Object.values(await minutes()).reduce((s, x) => s + x, 0), Number(total), "minutes changed");
}
const scenario = (name: string, fn: () => Promise<void>) =>
  test(name, async () => {
    await fn();
    await invariants();
  });

// ---- the cases from the brief ------------------------------------------------------

scenario("a single's plays move to the album, in the month they happened", async () => {
  await album("single", { type: "single", date: "2020-03-01" }, [{ uri: "s", title: "Song", plays: 40 }]);
  await album("LP", { date: "2020-05-01" }, [{ uri: "a", title: "Song", ms: 181_000 }, { uri: "b", title: "Other" }]);
  await rebuild();
  assert.ok(await same("s", "a"));
  assert.deepEqual(await minutes(), { LP: 40 });
  const months = await col(`select distinct extract(month from p.played_at at time zone 'America/New_York')::int
    from plays p join tracks t on t.uri = p.track_uri join songs s using (song_key) where s.home_album_id = 'LP'`);
  assert.deepEqual(months, [3]);
});

const shared = (prefix: string, plays: number) =>
  range(12).map((i) => ({ uri: `${prefix}${i}`, title: `Song ${i}`, plays }));
scenario("a deluxe is credited only with its extras", async () => {
  await album("orig", { name: "LP", date: "2020-01-01" }, shared("o", 5));
  await album("dlx", { name: "LP (Deluxe)", date: "2020-06-01" }, [
    ...shared("d", 2),
    ...range(4).map((i) => ({ uri: `x${i}`, title: `Extra ${i}`, plays: 10 })),
  ]);
  await rebuild();
  assert.deepEqual(await minutes(), { orig: 84, dlx: 40 });
  assert.equal(await baseOf("dlx"), "orig");
  assert.equal(await canon("dlx"), "dlx");
});

scenario("only the deluxe is stored, then the original is added", async () => {
  await album("dlx", { name: "LP (Deluxe)", date: "2020-06-01" }, [
    ...shared("d", 2),
    ...range(4).map((i) => ({ uri: `x${i}`, title: `Extra ${i}`, plays: 1 })),
  ]);
  await rebuild();
  assert.deepEqual(await minutes(), { dlx: 28 });
  await album("orig", { name: "LP", date: "2020-01-01" }, shared("o", 0));
  await rebuild();
  assert.deepEqual(await minutes(), { orig: 24, dlx: 4 });
});

scenario("a remaster merges", async () => {
  await album("one", {}, [{ uri: "a", title: "Song" }]);
  await album("two", {}, [{ uri: "b", title: "Song - 2011 Remaster", ms: 181_000 }]);
  await rebuild();
  assert.ok(await same("a", "b"));
});

scenario("a remix stays separate and is not reviewed", async () => {
  await album("one", {}, [{ uri: "a", title: "Song" }, { uri: "b", title: "Song (Remix)" }]);
  await rebuild();
  assert.ok(!(await same("a", "b")));
  assert.deepEqual(await reviews(), []);
});

scenario("20 seconds apart goes to review", async () => {
  await album("one", {}, [{ uri: "a", title: "Song" }]);
  await album("two", { date: "2021-01-01" }, [{ uri: "b", title: "Song", ms: 200_000 }]);
  await rebuild();
  assert.deepEqual(await reviews(), [{ song_key: "b", against_key: "a", reason: "length" }]);
});

scenario("a generic title goes to review", async () => {
  await album("one", {}, [{ uri: "a", title: "Intro" }]);
  await album("two", { date: "2021-01-01" }, [{ uri: "b", title: "Intro", ms: 181_000 }]);
  await rebuild();
  assert.deepEqual(await reviews(), [{ song_key: "b", against_key: "a", reason: "generic title" }]);
});

scenario("3:00, 3:02 and 3:04 do not chain", async () => {
  await album("one", { date: "2020-01-01" }, [{ uri: "a", title: "Song", ms: 180_000 }]);
  await album("two", { date: "2021-01-01" }, [{ uri: "b", title: "Song", ms: 182_000 }]);
  await album("three", { date: "2022-01-01" }, [{ uri: "c", title: "Song", ms: 184_000 }]);
  await rebuild();
  assert.ok(await same("a", "b"));
  assert.deepEqual(await reviews(), [{ song_key: "c", against_key: "a", reason: "length" }]);
});

scenario("the same title by two artists stays separate", async () => {
  await album("one", { artist: "A" }, [{ uri: "a", title: "Song" }]);
  await album("two", { artist: "B" }, [{ uri: "b", title: "Song" }]);
  await rebuild();
  assert.ok(!(await same("a", "b")));
  assert.deepEqual(await reviews(), []);
});

scenario("an album beats a compilation", async () => {
  await album("LP", { date: "2020-01-01" }, [{ uri: "a", title: "Song", plays: 1 }]);
  await album("hits", { date: "2019-01-01", type: "compilation" }, [{ uri: "b", title: "Song", plays: 9 }]);
  await rebuild();
  assert.deepEqual(await minutes(), { LP: 10 });
});

scenario("with equal dates the original is the base", async () => {
  await album("zz", { name: "LP", date: "2020-01-01" }, shared("o", 1));
  await album("aa", { name: "LP (Deluxe Edition)", date: "2020-01-01" }, [
    ...shared("d", 1),
    ...range(4).map((i) => ({ uri: `x${i}`, title: `Extra ${i}` })),
  ]);
  await rebuild();
  assert.equal(await baseOf("aa"), "zz");
  assert.equal(await homeOf("d1"), "zz");
});

scenario("a separated song stays separate, and undo merges it again", async () => {
  await album("one", {}, [{ uri: "a", title: "Song" }]);
  await album("two", { date: "2021-01-01" }, [{ uri: "b", title: "Song" }]);
  await rebuild();
  assert.ok(await same("a", "b"));
  for (const uri of ["b", "a"]) {
    await db.query("insert into song_overrides values ($1, $1)", [uri]);
    await rebuild();
    await rebuild();
    assert.ok(!(await same("a", "b")));
    assert.deepEqual(await reviews(), []);
    await db.query("delete from song_overrides");
    await rebuild();
    assert.ok(await same("a", "b"));
  }
});

// ---- the rest of the rules -------------------------------------------------------------

scenario("a missing or zero length goes to review", async () => {
  await album("one", {}, [{ uri: "a", title: "Song" }]);
  await album("two", { date: "2021-01-01" }, [{ uri: "b", title: "Song", ms: null }]);
  await album("three", { date: "2022-01-01" }, [{ uri: "c", title: "Song", ms: 0 }]);
  await rebuild();
  assert.deepEqual((await reviews()).map((r) => r.reason), ["no length", "no length"]);
});

scenario("one album: same slot merges, different slots go to review", async () => {
  await album("one", {}, [
    { uri: "a", title: "Song", pos: 1 },
    { uri: "b", title: "Song", pos: 1 },
    { uri: "c", title: "Song", pos: 7 },
  ]);
  await rebuild();
  assert.ok(await same("a", "b"));
  assert.deepEqual(await reviews(), [{ song_key: "c", against_key: "a", reason: "same album" }]);
});

scenario("differing guest credits go to review; the same guest written two ways merges", async () => {
  await album("one", {}, [{ uri: "a", title: "Song" }, { uri: "c", title: "Tune (with JID & Bas)" }]);
  await album("two", { date: "2021-01-01" }, [
    { uri: "b", title: "Song (feat. DaBaby)" },
    { uri: "d", title: "Tune [feat. Bas, JID]" },
  ]);
  await rebuild();
  assert.deepEqual(await reviews(), [{ song_key: "b", against_key: "a", reason: "guest credit" }]);
  assert.ok(await same("c", "d"));
});

test("title wording", async () => {
  const t = async (s: string) => (await col("select song_title($1)", [s]))[0];
  assert.equal(await t("Song - Live - 2011 Remaster"), "song - live");
  assert.equal(await t("Song - 2011 Remaster - Live"), "song - live");
  assert.equal(await t("Song (2015 Remastered Version)"), "song");
  assert.equal(await t("Song - Remastered 2009"), "song");
  assert.equal(await t("SONG  (feat. A (of B) & C) - REMIX"), "song - remix");
  assert.equal(await t("I Wasn’t There – Live"), "i wasn't there - live");
  assert.equal(await t("ÉLAN"), "élan");
  assert.equal(await t("Song (Taylor's Version)"), "song (taylor's version)");
  assert.equal(await t("(Remastered)"), "(remastered)");
  const b = async (s: string) => (await col("select album_base_name($1)", [s]))[0];
  assert.equal(await b("LP (Deluxe Edition) [2011 Remaster]"), "lp");
  assert.equal(await b("LP: Director's Cut"), "lp");
  assert.equal(await b("LP (DIRECTORS CUT)"), "lp");
  assert.equal(await b("Thriller 25 Super Deluxe Edition"), "thriller 25");
  assert.equal(await b("Love Deluxe"), "love deluxe");
  assert.equal(await b("1989 (Taylor's Version) [Deluxe]"), "1989 (taylor's version)");
  assert.equal(await b("LP (Live) [Deluxe]"), "lp (live)");
  assert.equal(await b("LP (Remixes)"), "lp (remixes)");
});

// ---- copies of one album ----------------------------------------------------------------

scenario("an edited re-release is the same album, shown as the later one", async () => {
  // Blush: 18 tracks, then re-issued with the single added in the middle
  await album("single", { type: "single", date: "2025-05-01" }, [{ uri: "dog", title: "Doggy", plays: 7 }]);
  await album("v1", { name: "Blush", date: "2025-06-27" }, range(18).map((i) => ({ uri: `v1-${i}`, title: `T${i}`, plays: 1 })));
  await album("v2", { name: "Blush", date: "2025-07-10" }, [
    ...range(9).map((i) => ({ uri: `v2-${i}`, title: `T${i}`, plays: 1 })),
    { uri: "v2-dog", title: "Doggy" },
    ...range(9, 10).map((i) => ({ uri: `v2-${i}`, title: `T${i}`, ms: 181_000 })),
  ]);
  await rebuild();
  assert.equal(await canon("v1"), "v2");
  assert.deepEqual(await minutes(), { v2: 34 });
  assert.deepEqual(await reviews(), []);
});

scenario("identical copies become one; a rated copy stands for the album", async () => {
  await album("c1", { name: "UTOPIA", date: "2023-07-26", total: 19 }, [{ uri: "a", title: "MELTDOWN", plays: 3 }]);
  await album("c2", { name: "UTOPIA", date: "2023-07-28", total: 19 }, [{ uri: "b", title: "FE!N", plays: 4 }]);
  await rebuild();
  assert.deepEqual(await minutes(), { c2: 7 });
  await db.query("with r as (insert into reviews (rating) values (9) returning id) insert into review_albums select 'c1', id, 0, 'lead' from r");
  await rebuild();
  assert.deepEqual(await minutes(), { c1: 7 });
});

scenario("a partly stored copy is recognised even when its extras are what was played", async () => {
  await album("c1", { name: "LP", date: "2024-01-16" }, range(17).map((i) => ({ uri: `a${i}`, title: `T${i}`, plays: 1 })));
  await album("c2", { name: "LP", date: "2024-01-21", total: 19 }, [
    ...range(4).map((i) => ({ uri: `b${i}`, title: `T${i}`, plays: 1 })),
    { uri: "n1", title: "New 1", plays: 1 },
    { uri: "n2", title: "New 2", plays: 1 },
  ]);
  await rebuild();
  assert.deepEqual(await minutes(), { c2: 23 });
});

scenario("across copies, an intro merges but a different length still goes to review", async () => {
  const tr = (p: string, ms: number) => [
    { uri: `${p}0`, title: "Intro" },
    { uri: `${p}x`, title: "FRIED", ms },
    ...range(6).map((i) => ({ uri: `${p}${i}`, title: `T${i}` })),
  ];
  await album("c1", { name: "LP", date: "2024-01-01" }, tr("a", 153_000));
  await album("c2", { name: "LP", date: "2024-02-01" }, tr("b", 166_000));
  await rebuild();
  assert.equal(await canon("c1"), "c2");
  assert.ok(await same("a0", "b0"));
  assert.deepEqual(await reviews(), [{ song_key: "bx", against_key: "ax", reason: "length" }]);
});

scenario("same name but different tracks, or a very different size, is not a copy", async () => {
  await album("w1", { name: "Weezer", date: "1994-01-01" }, range(10).map((i) => ({ uri: `b${i}`, title: `Blue ${i}` })));
  await album("w2", { name: "Weezer", date: "2001-01-01" }, range(10).map((i) => ({ uri: `g${i}`, title: `Green ${i}` })));
  await album("w3", { name: "Weezer", date: "2002-01-01" }, range(20).map((i) => ({ uri: `x${i}`, title: `Blue ${i}` })));
  await rebuild();
  assert.equal(new Set([await canon("w1"), await canon("w2"), await canon("w3")]).size, 3);
});

scenario("labelled editions are never copies, however they are punctuated", async () => {
  const tr = (p: string) => range(10).map((i) => ({ uri: `${p}${i}`, title: `T${i}` }));
  await album("orig", { name: "LP" }, tr("a"));
  await album("dc1", { name: "LP (DIRECTORS CUT)", date: "2021-01-01" }, tr("b"));
  await album("dc2", { name: "LP: DIRECTOR'S CUT", date: "2021-02-01" }, tr("c"));
  await album("plus", { name: "LP +", date: "2021-03-01" }, tr("d"));
  await rebuild();
  assert.equal(await canon("orig"), "orig");
  assert.equal(await canon("dc1"), "dc2");
  assert.equal(await canon("plus"), "plus");
  assert.equal(await baseOf("dc2"), "orig");
});

// ---- manual decisions ----------------------------------------------------------------------

scenario("a manual merge works across artists and carries later twins along", async () => {
  await album("one", { artist: "A" }, [{ uri: "a", title: "Song" }]);
  await album("two", { artist: "B", date: "2021-01-01" }, [{ uri: "b", title: "Song", ms: 200_000 }]);
  await db.query("insert into song_overrides values ('b', 'a')");
  await rebuild();
  assert.ok(await same("a", "b"));
  await album("three", { artist: "B", date: "2022-01-01" }, [{ uri: "c", title: "Song", ms: 200_500 }]);
  await rebuild();
  assert.ok(await same("a", "c"));
  assert.deepEqual(await reviews(), []);
});

scenario("confirming an automatic merge in the other direction is harmless", async () => {
  await album("one", {}, [{ uri: "a", title: "Song" }]);
  await album("two", { date: "2021-01-01" }, [{ uri: "b", title: "Song" }]);
  await album("three", { date: "2022-01-01" }, [{ uri: "c", title: "Song" }]);
  await db.query("insert into song_overrides values ('a', 'c'), ('b', 'c')");
  await rebuild();
  assert.ok((await same("a", "c")) && (await same("b", "c")));
});

test("decisions cannot loop", async () => {
  await db.query("insert into song_overrides values ('a', 'b'), ('b', 'c')");
  await assert.rejects(db.query("insert into song_overrides values ('c', 'a')"), /loop back/);
  await db.query("insert into edition_overrides (album_id, copy_of) values ('a', 'b')");
  await assert.rejects(db.query("insert into edition_overrides (album_id, copy_of) values ('b', 'a')"), /loop back/);
});

scenario("editions can be linked, unlinked, re-based and un-copied by hand, and undone", async () => {
  await album("orig", { name: "LP", date: "2020-01-01" }, shared("o", 1));
  await album("dlx", { name: "LP (Deluxe)", date: "2021-01-01" }, [...shared("d", 1), { uri: "x", title: "Extra" }]);
  await album("odd", { name: "LP: The Estate Sale", date: "2022-01-01" }, shared("e", 1));
  await album("copy", { name: "LP", date: "2020-02-01" }, shared("c", 1));
  await rebuild();
  assert.equal(await baseOf("odd"), "odd");
  assert.equal(await canon("orig"), "copy");
  await db.query(`insert into edition_overrides (album_id, family_album_id, is_base, copy_of) values
    ('odd', 'copy', false, null), ('dlx', null, true, null), ('orig', 'orig', false, 'orig')`);
  await rebuild();
  assert.equal(await baseOf("odd"), "dlx");
  assert.equal(await baseOf("copy"), "dlx");
  assert.equal(await canon("orig"), "orig");
  assert.equal(await baseOf("orig"), "orig");
  await db.query("delete from edition_overrides");
  await rebuild();
  assert.equal(await canon("orig"), "copy");
  assert.equal(await baseOf("dlx"), "copy");
  assert.equal(await baseOf("odd"), "odd");
});

scenario("a title-track single does not become an edition of its album", async () => {
  await album("sg", { name: "LP", type: "single", date: "2019-12-01" }, [{ uri: "s", title: "LP", plays: 1 }, { uri: "s2", title: "B-side" }]);
  await album("lp", { name: "LP" }, shared("o", 1));
  await rebuild();
  assert.equal(await baseOf("lp"), "lp");
  assert.equal(await baseOf("sg"), "sg");
});

test("the migration can be applied twice", async () => {
  await db.query(readFileSync("migrations/015_song_merging.sql", "utf8"));
});
