/** The curator's song and edition decisions, against a scratch database on the local Docker Postgres. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import pg from "pg";

const module: string = "../web/src/lib/server/song-decisions.ts"; // type-checked in web/
const { applyDecisions, loadReviews, loadDecisions, loadFamily, searchSongs, searchLibraryAlbums } = await import(module);

const SERVER = "postgresql://postgres:postgres@localhost:5432";
const DB = "song_decisions_test";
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
beforeEach(() =>
  db.query(`truncate plays, track_artists, tracks, albums, artists, reviews, review_albums, songs,
            song_reviews, song_overrides, edition_overrides cascade`),
);

type T = [uri: string, title: string, seconds?: number, plays?: number];
let year = 2000;
const album = async (id: string, name: string, tracks: T[], artist = "A") => {
  await db.query("insert into artists (id, uri, name) values ($1, $1, $1) on conflict do nothing", [artist]);
  await db.query(
    `insert into albums (id, uri, name, release_date, primary_artist_id, total_tracks, album_type)
     values ($1, $1, $2, make_date($3, 1, 1), $4, $5, $6)`,
    [id, name, year++, artist, tracks.length, tracks.length > 1 ? "album" : "single"],
  );
  for (const [i, [uri, title, s = 180, plays = 1]] of tracks.entries()) {
    await db.query(
      `insert into tracks (uri, id, name, album_id, duration_ms, disc_number, track_number) values ($1, $1, $2, $3, $4, 1, $5)`,
      [uri, title, id, s * 1000, i + 1],
    );
    await db.query("insert into track_artists values ($1, $2)", [uri, artist]);
    await db.query(
      `insert into plays (track_uri, track_name, played_at, ms_played, source)
       select $1, $1, '2024-01-01'::timestamptz + i * interval '1 hour', 60000, 'export' from generate_series(1, $2::int) i`,
      [uri, plays],
    );
  }
};
const filler = (p: string, n = 7): T[] => Array.from({ length: n }, (_, i) => [`${p}${i}`, `Filler ${i}`]);
const regroup = () => db.query("select rebuild_songs()");
const groups = async (...uris: string[]) => {
  const { rows } = await db.query("select song_key, array_agg(uri order by uri) u from tracks where uri = any($1) group by 1", [uris]);
  return rows.map((r) => r.u.join("+")).sort().join(" ");
};
const families = async () => {
  const { rows } = await db.query("select family_key, array_agg(id order by id) u from albums where id = canonical_id group by 1");
  return rows.map((r) => r.u.join("+")).sort().join(" ");
};
const undoAll = async () => {
  for (const d of await loadDecisions(db)) await applyDecisions(db, [{ op: "undo", kind: d.kind, at: d.at }]);
  assert.deepEqual(await loadDecisions(db), []);
};

/** The single and its re-release (3:00) and the album version (3:20). */
async function doggy(): Promise<void> {
  await album("sg", "Doggy", [["s", "Doggy", 180, 5]]);
  await album("sg2", "Doggy / Other", [["s2", "Doggy", 181, 2], ["o", "Other"]]);
  await album("lp", "Blush", [["b", "Doggy", 200, 9], ...filler("f")]);
  await regroup();
  assert.equal(await groups("s", "s2", "b"), "b s+s2");
}

test("review list shows both versions; Merge settles it; Undo brings it back", async () => {
  await doggy();
  const [r, ...rest] = await loadReviews(db);
  assert.equal(rest.length, 0);
  assert.equal(r.reason, "length");
  const sides = [r.song, r.against].sort((x, y) => x.plays - y.plays);
  assert.deepEqual(sides.map((s) => [s.album, s.duration_ms, s.plays, s.releases]), [["Doggy", 180000, 7, 2], ["Blush", 200000, 9, 1]]);
  await applyDecisions(db, [{ op: "merge", song: r.key, into: r.against_key }]);
  assert.equal(await groups("s", "s2", "b"), "b+s+s2");
  assert.deepEqual(await loadReviews(db), []);
  await undoAll();
  assert.equal(await groups("s", "s2", "b"), "b s+s2");
  assert.equal((await loadReviews(db)).length, 1);
});

test("Keep separate holds through later runs, for either side, with all versions", async () => {
  await doggy();
  for (const [song, against] of [["s", "b"], ["b", "s"]]) {
    await applyDecisions(db, [{ op: "keep", song, against }]);
    await regroup();
    assert.equal(await groups("s", "s2", "b"), "b s+s2");
    assert.deepEqual(await loadReviews(db), []);
    await undoAll();
  }
});

test("Keep separate works for two same-length songs on one album", async () => {
  await album("x", "First", [["a", "Intro theme", 180], ["a2", "Intro theme", 180], ...filler("f")]);
  await album("y", "Second", [["c", "Intro theme", 180], ...filler("g")]);
  await regroup();
  const [r] = await loadReviews(db);
  assert.ok(r);
  const before = await groups("a", "a2", "c");
  await applyDecisions(db, [{ op: "keep", song: r.against_key, against: r.key }]);
  assert.equal(await groups("a", "a2", "c"), before);
  assert.deepEqual(await loadReviews(db), []);
});

test("a separated version never merges again by itself, whichever one it is", async () => {
  await album("sg", "Song", [["s", "Song"]]);
  await album("lp", "Record", [["a", "Song"], ...filler("f")]);
  await album("co", "Hits", [["h", "Song"], ...filler("g", 9)]);
  await regroup();
  assert.equal(await groups("s", "a", "h"), "a+h+s");
  for (const [track, want] of [["s", "a+h s"], ["a", "a h+s"], ["h", "a+s h"]]) {
    await applyDecisions(db, [{ op: "separate", track }]);
    await regroup();
    assert.equal(await groups("s", "a", "h"), want);
    await undoAll();
    assert.equal(await groups("s", "a", "h"), "a+h+s");
  }
});

test("separating the version others were merged into keeps the others together", async () => {
  await doggy();
  await applyDecisions(db, [{ op: "merge", song: "b", into: "s" }]);
  await applyDecisions(db, [{ op: "separate", track: "s" }]);
  assert.equal(await groups("s", "s2", "b"), "b+s2 s");
});

test("songs by different artists can be merged by hand, and separated again", async () => {
  await album("k", "Vol. 1", [["k1", "Carnival"], ...filler("f")], "Ye");
  await album("v", "Vol. One", [["v1", "Carnival"], ...filler("g")], "Both");
  await regroup();
  await applyDecisions(db, [{ op: "merge", song: "k1", into: "v1" }]);
  assert.equal(await groups("k1", "v1"), "k1+v1");
  const [hit] = await searchSongs(db, "carnival");
  assert.equal(hit.artist, "Both");
  assert.equal(hit.versions.length, 2);
  await applyDecisions(db, [{ op: "separate", track: "k1" }]);
  assert.equal(await groups("k1", "v1"), "k1 v1");
});

test("several decisions go through together or not at all", async () => {
  await doggy();
  const all = [{ op: "merge", song: "b", into: "s" }, { op: "merge", song: "nope", into: "s" }];
  await assert.rejects(applyDecisions(db, all), /no longer in the library/);
  assert.equal(await groups("s", "s2", "b"), "b s+s2");
  assert.deepEqual(await loadDecisions(db), []);
  await applyDecisions(db, [{ op: "merge", song: "b", into: "s" }, { op: "keep", song: "o", against: "f0" }]);
  assert.equal((await loadDecisions(db)).length, 2); // undone one by one
});

test("editions: link, set base, unlink, undo", async () => {
  await album("lp", "Record", filler("a"));
  await album("dx", "Record (Deluxe)", [...filler("b"), ["b9", "Bonus"]]);
  await album("odd", "USB", [...filler("c"), ["c9", "Hidden"], ["c10", "Hidden 2"]]);
  await regroup();
  assert.equal(await families(), "dx+lp odd");

  await applyDecisions(db, [{ op: "link", album: "odd", to: "dx" }]);
  assert.equal(await families(), "dx+lp+odd");
  assert.equal((await loadFamily(db, "odd")).editions[0].id, "lp");

  await applyDecisions(db, [{ op: "base", album: "dx" }]);
  assert.equal((await loadFamily(db, "odd")).editions[0].id, "dx");

  await applyDecisions(db, [{ op: "unlink", album: "dx" }]); // the base, with one linked to it
  assert.equal(await families(), "dx lp+odd");
  await regroup();
  assert.equal(await families(), "dx lp+odd");

  await undoAll();
  assert.equal(await families(), "dx+lp odd");
});

test("copies: same album, not a copy, undo; the rated one stands for it", async () => {
  await album("one", "Record", filler("a"));
  await album("two", "Rekord", filler("b"));
  await album("dx", "Record (Deluxe)", [...filler("c"), ["c9", "Bonus"]]);
  await db.query("with r as (insert into reviews (rating) values (8) returning id) insert into review_albums select 'one', id, 0, 'lead' from r");
  await regroup();
  assert.equal(await families(), "dx+one two");
  await applyDecisions(db, [{ op: "link", album: "two", to: "one" }]);
  await applyDecisions(db, [{ op: "copy", album: "two", to: "one" }]);
  assert.equal(await families(), "dx+one"); // the earlier link doesn't break the family
  assert.deepEqual((await loadFamily(db, "two")).editions.find((e: { id: string }) => e.id === "one").copies.map((c: { id: string }) => c.id), ["two"]);
  await applyDecisions(db, [{ op: "uncopy", album: "two" }]);
  assert.equal(await families(), "dx+one two");
  await undoAll();
  assert.equal(await families(), "dx+one two");
});

test("an automatic copy can be split off and stays split", async () => {
  for (const id of ["c1", "c2", "c3"]) await album(id, "Record", filler(id));
  await regroup();
  assert.equal(await families(), "c3");
  await applyDecisions(db, [{ op: "uncopy", album: "c3" }]); // the one standing for the album
  await regroup();
  assert.equal((await loadFamily(db, "c1")).id, "c2");
  assert.equal((await loadFamily(db, "c3")).id, "c3");
  await undoAll();
  assert.equal(await families(), "c3");
});

test("a link between albums later recognised as copies leaves the family alone", async () => {
  await album("one", "Record", filler("a"));
  await album("two", "Record", filler("b", 20));
  await album("dx", "Record (Deluxe)", [...filler("c"), ["c9", "Bonus"]]);
  await regroup();
  await db.query("insert into edition_overrides (album_id, family_album_id) values ('two', 'one')");
  await db.query("update albums set total_tracks = 7 where id = 'two'");
  await db.query("delete from track_artists where track_uri in (select uri from tracks where album_id = 'two' and track_number > 7)");
  await db.query("delete from tracks where album_id = 'two' and track_number > 7");
  await regroup();
  assert.equal(await families(), "dx+two");
});

test("search: by title, artist or album, with odd characters taken literally", async () => {
  await album("lp", "100% Real", [["a", "Song_One"], ...filler("f")], "Zed");
  await regroup();
  assert.equal((await searchSongs(db, "song_")).length, 1);
  assert.equal((await searchSongs(db, "%")).length, 8);
  assert.deepEqual(await searchSongs(db, ""), []); // nothing merged yet
  assert.equal((await searchLibraryAlbums(db, "zed"))[0].id, "lp");
});
