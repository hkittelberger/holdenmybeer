/** Migration 016 and the review writes, against a scratch database on the local Docker Postgres. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import pg from "pg";

const module: string = "../web/src/lib/server/reviews.ts";
const { saveRating, deleteRating, setShowcase } = await import(module);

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
  assert.deepEqual(await originals(), was);
  assert.deepEqual(await copied(), was.map(({ album_id, ...r }) => ({ album_id, role: "lead", position: 0, ...r })));
  const { rows } = await db.query("select prosrc from pg_proc where proname = 'rebuild_songs'");
  assert.doesNotMatch(rows[0].prosrc, /album_ratings/);
  await db.query("select rebuild_songs()");
});

test("saving files a new review, then edits it and keeps its Top 5 slot", async () => {
  const input = { album_id: "d", rating: 7, date_rated: "2024-03-04", top_songs: ["x"], review_notes: "First" };
  await saveRating(db, input);
  await saveRating(db, { ...input, album_id: "a", rating: 8.5 });
  await saveRating(db, { ...input, rating: 6.5, review_notes: null });
  const d = await review("d");
  assert.deepEqual([d.rating, d.top_songs, d.review_notes, d.showcase_rank], ["6.5", ["x"], null, null]);
  const a = await review("a");
  assert.deepEqual([a.rating, a.showcase_rank], ["8.5", 2]);
  assert.equal((await copied()).length, 4);
});

test("a save that fails leaves nothing behind", async () => {
  const input = { album_id: "e", rating: 7, date_rated: null, top_songs: [], review_notes: null };
  await assert.rejects(saveRating(db, { ...input, album_id: "missing" }));
  await assert.rejects(saveRating(db, { ...input, rating: 7.3 }));
  assert.equal((await db.query("select count(*)::int as n from reviews")).rows[0].n, 4);
});

test("an album of a package opens, saves and deletes the shared review", async () => {
  await db.query("insert into review_albums select 'e', review_id, 1, 'package' from review_albums where album_id = 'd'");
  await saveRating(db, { album_id: "e", rating: 9, date_rated: null, top_songs: [], review_notes: "Both" });
  assert.equal((await review("d")).rating, "9.0");
  await setShowcase(db, ["c", "e", "a"]);
  assert.deepEqual(await ranks(), ["c", "d", "a"]);
  await deleteRating(db, "e");
  assert.equal(await review("d"), undefined);
  assert.deepEqual(await ranks(), ["c", "a"]);
});

test("none of this touched album_ratings", async () => {
  const { rows } = await db.query("select album_id, rating::text, showcase_rank from album_ratings order by album_id");
  assert.deepEqual(rows, [
    { album_id: "a", rating: "9.5", showcase_rank: 2 },
    { album_id: "b", rating: "0.0", showcase_rank: 1 },
    { album_id: "c", rating: "10.0", showcase_rank: null },
  ]);
});
