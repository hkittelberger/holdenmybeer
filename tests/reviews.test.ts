/** Migration 016 and the review writes, against a scratch database on the local Docker Postgres. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, beforeEach, describe, test } from "node:test";
import pg from "pg";

const module: string = "../web/src/lib/server/reviews.ts";
const { ReviewConflict, ReviewError, saveReview, deleteReview, setShowcase, loadReviewOf, loadReviewRecords, regroupIfNew } = await import(module);

const SERVER = "postgresql://postgres:postgres@localhost:5432";
const DB = "reviews_test";
const MIGRATION = "016_album_packages.sql";
let db: pg.Pool;

const run = (file: string) => db.query(readFileSync(`migrations/${file}`, "utf8"));
const FIELDS = "rating::text, date_rated::text, top_songs, review_notes, showcase_rank, created_at, updated_at";
const originals = async () => (await db.query(`select album_id, ${FIELDS} from album_ratings order by album_id`)).rows;
const copied = async () =>
  (await db.query(`select album_id, role, position, ${FIELDS} from reviews join review_albums on review_id = id order by album_id`)).rows;
const review = async (album: string) =>
  (await db.query(`select r.* from reviews r join review_albums on review_id = id where album_id = $1`, [album])).rows[0];
const ranks = async () =>
  (await db.query("select album_id from reviews join review_albums on review_id = id and role = 'lead' where showcase_rank is not null order by showcase_rank")).rows.map((r) => r.album_id);

before(async () => {
  const admin = new pg.Client({ connectionString: `${SERVER}/postgres` });
  await admin.connect();
  await admin.query(`drop database if exists ${DB} with (force)`);
  await admin.query(`create database ${DB} template template0 lc_collate 'C.UTF-8' lc_ctype 'C.UTF-8'`);
  await admin.end();
  db = new pg.Pool({ connectionString: `${SERVER}/${DB}`, options: "-c search_path=public" });
  for (const f of readdirSync("migrations").sort()) if (!f.startsWith("006") && f < MIGRATION) await run(f);
  await db.query("insert into albums (id, uri, name) select x, x, x from unnest('{a,b,c,d,e}'::text[]) x");
  await db.query(`insert into album_ratings values
    ('a', 9.5, '2024-01-02', '{t2,t1,t3}', 'Notes, with "quotes" and' || chr(10) || 'a new line', 2, '2024-01-02', '2024-02-03'),
    ('b', 0, null, null, null, 1, '2024-01-01', '2024-01-01'),
    ('c', 10, '2023-05-06', '{}', '', null, '2024-01-03', '2024-01-03')`);
});
after(() => db.end());

test("the migration copies every field and leaves the originals alone", async () => {
  const was = await originals();
  await run(MIGRATION);
  for (const f of readdirSync("migrations").sort()) if (f > MIGRATION) await run(f);
  assert.deepEqual(await originals(), was);
  assert.deepEqual(await copied(), was.map(({ album_id, ...r }) => ({ album_id, role: "lead", position: 0, ...r })));
  const { rows } = await db.query("select prosrc from pg_proc where proname = 'rebuild_songs'");
  assert.doesNotMatch(rows[0].prosrc, /album_ratings/);
  await db.query("select rebuild_songs()");
  await saveReview(db, { ...BASE, review_id: await idOf("a"), lead: "a", back: "d" });
  await deleteReview(db, await idOf("b"));
  assert.deepEqual(await originals(), was); // saving and deleting leave them alone too
});

const BASE = { review_id: null, back: null, editions: [], replace: [], rating: 8, date_rated: "2024-03-04", top_songs: [], review_notes: null, concert_years: [] };
const save = (over: object) => saveReview(db, { ...BASE, ...over });
const idOf = async (album: string): Promise<number> => (await review(album))?.id;
const links = async (album: string) =>
  (await db.query("select album_id || ':' || role as l from review_albums where review_id = (select review_id from review_albums where album_id = $1) order by position", [album])).rows.map((r) => r.l).join(" ");
const count = async () => (await db.query("select count(*)::int as n from reviews")).rows[0].n;

describe("saving", () => {
  // mez and hyp are a pair, hyp2 another release of hyp, mezdx a deluxe of mez
  const album = async (id: string, name: string, titles: string[]) => {
    await db.query("insert into albums (id, uri, name, primary_artist_id, total_tracks, album_type, release_date) values ($1, $1, $2, 'S', $3, 'album', '2005-01-01')", [id, name, titles.length]);
    for (const [i, t] of titles.entries()) {
      await db.query("insert into tracks (uri, id, name, album_id, duration_ms, disc_number, track_number) values ($1, $1, $2, $3, 180000, 1, $4)", [`${id}-${i}`, t, id, i + 1]);
      await db.query("insert into track_artists values ($1, 'S')", [`${id}-${i}`]);
    }
  };
  const titles = (p: string) => Array.from({ length: 6 }, (_, i) => `${p} ${i}`);
  beforeEach(async () => {
    await db.query("truncate album_ratings, reviews, review_albums, tracks, track_artists, albums, artists, songs, edition_overrides cascade");
    await db.query("insert into artists (id, uri, name) values ('S', 'S', 'S')");
    await album("mez", "Mezmerize", titles("M"));
    await album("mezdx", "Mezmerize (Deluxe)", [...titles("M"), "Bonus"]);
    await album("hyp", "Hypnotize", titles("H"));
    await album("hyp2", "Hypnotize", titles("H"));
    await album("other", "Other", titles("O"));
    await db.query("select rebuild_songs()");
  });

  test("files a review, then edits it and keeps its Top 5 slot", async () => {
    await save({ lead: "mez", review_notes: "First" });
    const id = await idOf("mez");
    await setShowcase(db, [id]);
    await save({ review_id: id, lead: "mez", rating: 6.5 });
    const r = await review("mez");
    assert.deepEqual([r.id, r.rating, r.review_notes, r.showcase_rank], [id, "6.5", null, 1]);
  });

  test("concert years are kept once each, oldest first, and can be taken off", async () => {
    await save({ lead: "mez", concert_years: [2022, 2024, 2022] });
    assert.deepEqual((await loadReviewOf(db, "mez")).concert_years, [2022, 2024]);
    await save({ review_id: await idOf("mez"), lead: "mez" });
    assert.deepEqual((await loadReviewOf(db, "mez")).concert_years, []);
    await assert.rejects(save({ lead: "other", concert_years: [20] }));
  });

  test("a save that fails leaves nothing behind", async () => {
    await save({ lead: "hyp" });
    const id = await idOf("hyp");
    await assert.rejects(save({ lead: "missing" }), ReviewError);
    await assert.rejects(save({ lead: "mez", rating: 7.3 }));
    await assert.rejects(save({ lead: "mez", back: "hyp", replace: [id], rating: 7.3 })); // after the old one was taken apart
    assert.equal(await idOf("hyp"), id);
    assert.equal(await count(), 1);
  });

  test("a package: one review, picks from both, either album opens it, swapping keeps it", async () => {
    await save({ lead: "mez", back: "hyp", rating: 9, top_songs: ["hyp-1", "mez-2", "hyp-3"] });
    assert.equal(await links("mez"), "mez:lead hyp:package");
    const id = await idOf("mez");
    for (const a of ["mez", "hyp", "hyp2"]) assert.equal((await loadReviewOf(db, a)).id, id);
    const [r] = await loadReviewRecords(db);
    assert.deepEqual(r.top_songs.map((s: { name: string }) => s.name), ["H 1", "M 2", "H 3"]);
    assert.deepEqual(r.albums.map((a: { id: string; tracks: unknown[] }) => [a.id, a.tracks.length]), [["mez", 6], ["hyp", 6]]);
    await save({ review_id: id, lead: "hyp", back: "mez", top_songs: ["hyp-1", "mez-2"] });
    assert.equal(await links("mez"), "hyp:lead mez:package");
    assert.equal(await count(), 1);
  });

  test("an album with its own review is never replaced without being asked", async () => {
    await save({ lead: "hyp", rating: 7, review_notes: "Mine" });
    const own = await idOf("hyp");
    for (const back of ["hyp", "hyp2"]) // its other release counts as the same album
      await assert.rejects(save({ lead: "mez", back }), (e: { reviews: number[] }) => e instanceof ReviewConflict && e.reviews[0] === own);
    await assert.rejects(save({ lead: "hyp" }), ReviewConflict); // filed in another tab meanwhile
    assert.equal((await review("hyp")).review_notes, "Mine");
    assert.equal(await review("mez"), undefined);
    await save({ lead: "mez", back: "hyp", replace: [own] });
    assert.equal(await count(), 1);
    assert.equal(await links("hyp"), "mez:lead hyp:package");
  });

  test("taking the lead out of another package leaves the rest its review", async () => {
    await save({ lead: "mez", back: "hyp", rating: 9, top_songs: ["mez-0", "hyp-0"] });
    await save({ lead: "other", back: "mez", replace: [await idOf("mez")] });
    assert.equal(await links("other"), "other:lead mez:package");
    assert.equal(await links("hyp"), "hyp:lead");
    const r = await review("hyp");
    assert.deepEqual([r.rating, r.top_songs], ["9.0", ["hyp-0"]]);
  });

  test("removing an album keeps the review on the lead and clears only that album's picks", async () => {
    await save({ lead: "mez", back: "hyp", top_songs: ["hyp-1", "mez-2", "unknown"], review_notes: "Both" });
    await save({ review_id: await idOf("mez"), lead: "mez", top_songs: ["hyp-1", "mez-2", "unknown"], review_notes: "Both" });
    assert.equal(await review("hyp"), undefined);
    assert.deepEqual((await review("mez")).top_songs, ["mez-2", "unknown"]);
  });

  test("a pick whose album isn't known is kept", async () => {
    await save({ lead: "mez", top_songs: ["mez-1", "gone"] });
    await db.query("update tracks set album_id = null where uri = 'mez-1'");
    await save({ review_id: await idOf("mez"), lead: "mez", top_songs: ["mez-1", "gone"] });
    assert.deepEqual((await review("mez")).top_songs, ["mez-1", "gone"]);
  });

  test("one score for an original and its deluxe", async () => {
    await save({ lead: "mez", back: "hyp", editions: ["mezdx"], top_songs: ["mezdx-6"] });
    assert.equal(await links("mez"), "mez:lead hyp:package mezdx:edition");
    assert.deepEqual((await review("mezdx")).top_songs, ["mezdx-6"]);
    await db.query("insert into edition_overrides (album_id, family_album_id) values ('mezdx', 'mezdx')"); // unlinked later
    await db.query("select rebuild_songs()");
    await save({ review_id: await idOf("mez"), lead: "mez", back: "hyp", editions: ["mezdx"], rating: 5 });
    assert.equal((await review("mezdx")).rating, "5.0");
  });

  test("combinations that make no sense are refused", async () => {
    await assert.rejects(save({ lead: "mez", back: "mez" }), /twice/);
    await assert.rejects(save({ lead: "hyp", back: "hyp2" }), /two releases/);
    await assert.rejects(save({ lead: "mez", back: "mezdx" }), /two editions/);
    await assert.rejects(save({ lead: "mez", editions: ["other"] }), /not an edition/);
    await assert.rejects(save({ lead: "mez", review_id: 9999 }), /no longer exists/);
    assert.equal(await count(), 0);
  });

  test("an album new to the library is grouped before the checks", async () => {
    await album("hyp3", "Hypnotize", titles("H"));
    await save({ lead: "hyp" });
    await regroupIfNew(db, ["mez", "hyp3"]);
    await assert.rejects(save({ lead: "mez", back: "hyp3" }), ReviewConflict);
  });

  test("the Top 5 holds reviews; deleting one unrates every album in it", async () => {
    await save({ lead: "mez", back: "hyp" });
    await save({ lead: "other" });
    await setShowcase(db, [await idOf("other"), await idOf("hyp")]);
    assert.deepEqual(await ranks(), ["other", "mez"]);
    await deleteReview(db, await idOf("hyp"));
    assert.equal(await review("mez"), undefined);
    assert.deepEqual(await ranks(), ["other"]);
  });
});
