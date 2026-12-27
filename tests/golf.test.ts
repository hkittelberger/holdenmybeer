/** Migration 018, the golf import and the course lookup, on the local Docker Postgres. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import pg from "pg";
import { readArchitects, readNote, readPositions } from "../scripts/lib/golf-files.ts";
import { importArchitects, importCourses, type CourseRow } from "../scripts/lib/golf-write.ts";

const module: string = "../web/src/lib/server/course-lookup.ts";
const { searchCourses, searchPlan, CourseLookupError } = await import(module);

const SERVER = "postgresql://postgres:postgres@localhost:5432";
const DB = "golf_test";
let db: pg.Client;

const course = (over: Partial<CourseRow> = {}): CourseRow => ({
  name: "Erin Hills", former_names: [], city: "Hartford", region: "WI", country: "US", lat: 43.2, lng: -88.4, location_source: "osm",
  osm_type: "way", osm_id: 12743570098, bbox: [-88.5, 43.1, -88.3, 43.3], played_year: 2022, played_month: null, played_day: null,
  closed: false, us_open_years: [2017], pga_tour_site: false, college_home: null, private_note: null, ...over,
});
const all = async () => (await db.query("select * from golf_courses order by id")).rows;

before(async () => {
  const admin = new pg.Client({ connectionString: `${SERVER}/postgres` });
  await admin.connect();
  await admin.query(`drop database if exists ${DB} with (force)`);
  await admin.query(`create database ${DB} template template0`);
  await admin.end();
  db = new pg.Client({ connectionString: `${SERVER}/${DB}`, options: "-c search_path=public" });
  await db.connect();
  await db.query(readFileSync("migrations/018_golf.sql", "utf8"));
});
after(() => db.end());
beforeEach(() => db.query("truncate golf_courses, golf_architects, golf_imports, golf_lookup_cache restart identity cascade"));

describe("import", () => {
  test("running it twice changes nothing", async () => {
    const rows = new Map([["Erin Hills Golf Course", course()], ["Second", course({ name: "Second" })]]);
    assert.equal((await importCourses(db, rows)).added, 2);
    const first = await all();
    const again = await importCourses(db, rows);
    assert.deepEqual([again.added, again.updated.length, again.unchanged], [0, 0, 2]);
    assert.deepEqual(await all(), first);
  });

  test("a correction updates the course, but never over an edit made in admin", async () => {
    await importCourses(db, new Map([["a", course()]]));
    await db.query("update golf_courses set city = 'Erin', played_month = 6, top10_rank = 1");
    const fixed = course({ city: "Hartford Township", closed: true, played_year: 2021 });
    const done = await importCourses(db, new Map([["a", fixed]]));
    const [c] = await all();
    assert.deepEqual([c.city, c.closed, c.played_year, c.played_month, c.top10_rank], ["Erin", true, 2022, 6, 1]);
    assert.deepEqual(done.kept, ["Erin Hills: played_year", "Erin Hills: city"]);
    assert.equal((await importCourses(db, new Map([["a", fixed]]))).updated.length, 0);
    assert.equal((await all())[0].city, "Erin");
  });

  test("a moved pin replaces the whole position", async () => {
    await importCourses(db, new Map([["a", course()]]));
    await importCourses(db, new Map([["a", course({ lat: 43.25, location_source: "manual", osm_type: null, osm_id: null, bbox: null })]]));
    const [c] = await all();
    assert.deepEqual([c.lat, c.location_source, c.osm_id, c.bbox], [43.25, "manual", null, null]);
  });

  test("a course deleted in admin stays deleted", async () => {
    await importCourses(db, new Map([["a", course()]]));
    await db.query("delete from golf_courses");
    assert.deepEqual((await importCourses(db, new Map([["a", course()]]))).deleted, ["a"]);
    assert.equal((await all()).length, 0);
  });

  test("two courses with one name get different slugs, and a failure imports nothing", async () => {
    await importCourses(db, new Map([["a", course()], ["b", course({ city: "Dallas" })]]));
    assert.deepEqual((await all()).map((c) => c.slug), ["erin-hills", "erin-hills-dallas"]);
    await assert.rejects(importCourses(db, new Map([["c", course({ name: "New" })], ["d", course({ name: "Bad", played_day: 3 })]])));
    assert.equal((await all()).length, 2);
  });
});

describe("architects", () => {
  const credits = async () => (await db.query("select string_agg(a.name, '; ' order by ca.position) as names from golf_course_architects ca join golf_architects a on a.id = ca.architect_id group by ca.course_id order by ca.course_id")).rows.map((r) => r.names);

  test("co-designers are credited in order, once each, and an admin edit is kept", async () => {
    await importCourses(db, new Map([["a", course()], ["b", course({ name: "B" })]]));
    const first = new Map([["a", ["Michael Hurdzan", "Dana Fry"]], ["b", ["Dana Fry"]]]);
    assert.equal((await importArchitects(db, first)).added, 2);
    assert.deepEqual(await credits(), ["Michael Hurdzan; Dana Fry", "Dana Fry"]);
    assert.equal((await importArchitects(db, first)).unchanged, 2);
    // the course import must not forget what was credited
    await importCourses(db, new Map([["a", course({ closed: true })]]));
    assert.equal((await importArchitects(db, first)).unchanged, 2);
    await db.query("delete from golf_course_architects where course_id = 1 and position = 0");
    const next = await importArchitects(db, new Map([["a", ["Ron Whitten"]], ["b", ["Ron Whitten"]]]));
    assert.deepEqual([next.kept.length, next.updated.length], [1, 1]);
    assert.deepEqual(await credits(), ["Dana Fry", "Ron Whitten"]);
  });

  test("rows with something to do are left out", () => {
    const path = join(mkdtempSync(join(tmpdir(), "golf-")), "architects.csv");
    writeFileSync(path, "Course,Architects,To do\r\nA,Pete Dye; Alice Dye,\r\nB,Pete Dye,check\r\nC,,\r\n");
    assert.deepEqual([...readArchitects(path)], [["A", ["Pete Dye", "Alice Dye"]]]);
  });
});

test("page numbers: first, last and current, with one-page gaps filled in", async () => {
  const pages: string = "../web/src/lib/design/pageList.ts";
  const { pageList } = await import(pages);
  const show = (page: number, count: number, phone: boolean) => pageList(page, count, phone).map((p: number | null) => (p === null ? "…" : p + 1)).join(" ");
  assert.equal(show(0, 3, false), "1 2 3");
  assert.equal(show(0, 21, false), "1 2 3 … 21");
  assert.equal(show(3, 21, false), "1 2 3 4 5 … 21");
  assert.equal(show(10, 21, false), "1 … 10 11 12 … 21");
  assert.equal(show(20, 21, false), "1 … 20 21");
  assert.equal(show(0, 21, true), "1 2 … 21");
  assert.equal(show(2, 21, true), "1 2 3 … 21");
  assert.equal(show(10, 21, true), "1 … 11 … 21");
});

test("the database refuses impossible dates, ranks and positions", async () => {
  await importCourses(db, new Map([["a", course()], ["b", course({ name: "B" })]]));
  const set = (sql: string) => db.query(`update golf_courses set ${sql} where slug = 'b'`);
  await set("played_month = 2, played_day = 28");
  for (const bad of ["played_month = 2, played_day = 30", "played_month = null, played_day = 1", "top10_rank = 11", "lat = 91", "country = 'usa'", "osm_id = null", "slug = 'Not A Slug'"]) {
    await assert.rejects(set(bad), bad);
  }
  await db.query("update golf_courses set top10_rank = 1 where slug = 'erin-hills'");
  await assert.rejects(set("top10_rank = 1"));
});

test("notes and pasted coordinates", () => {
  const n = readNote("2016 U.S. Open Site / Top 100 Public Course (#10)");
  assert.deepEqual([n.usOpenYears, n.ranks], [[2016], [{ list: "public", rank: 10 }]]);
  assert.deepEqual(readPositions("tests/no-such-file.csv"), new Map());
});

describe("lookup", () => {
  const realFetch = globalThis.fetch;
  let asked: { q: string; at: number; agent: string }[];
  let answers: Record<string, object[]>;
  const place = (name: string, over = {}) => ({
    osm_type: "way", osm_id: 1, lat: "43.24", lon: "-88.40", category: "leisure", type: "golf_course", name,
    boundingbox: ["43.23", "43.25", "-88.41", "-88.39"], address: { village: "Erin", country_code: "us", "ISO3166-2-lvl4": "US-WI" }, ...over,
  });
  beforeEach(() => {
    asked = []; answers = {};
    globalThis.fetch = (async (u: string, init: RequestInit) => {
      const q = new URL(u).searchParams.get("q")!;
      asked.push({ q, at: Date.now(), agent: (init.headers as Record<string, string>)["User-Agent"] });
      return new Response(JSON.stringify(answers[q] ?? []));
    }) as typeof fetch;
  });
  afterEach(() => { globalThis.fetch = realFetch; });

  test("tries simpler words, a second apart, keeps only golf courses and saves the answer", async () => {
    answers["Erin Hills golf course"] = [place("Erin Hills Road", { category: "highway", type: "residential" }), place("Erin Hills")];
    const hits = await searchCourses(db, " The Erin  Hills Golf Club ");
    assert.deepEqual(hits, [{ osmType: "way", osmId: 1, name: "Erin Hills", city: "Erin", region: "WI", country: "US", lat: 43.24, lng: -88.4, bbox: [-88.41, 43.23, -88.39, 43.25] }]);
    assert.deepEqual(asked.map((a) => a.q), ["The Erin Hills Golf Club", "Erin Hills golf course"]);
    assert.ok(asked[1].at - asked[0].at >= 1000);
    assert.match(asked[0].agent, /holdenmybeer/);
    assert.deepEqual(await searchCourses(db, "the erin hills golf club"), hits);
    assert.equal(asked.length, 2);
  });

  test("adds the city last, and finds nothing without an error", async () => {
    assert.deepEqual(searchPlan("Fair Oaks Ranch Golf & Country Club", "Boerne"), ["Fair Oaks Ranch Golf & Country Club", "Fair Oaks Ranch golf course", "Fair Oaks Ranch golf course, Boerne", "Fair Oaks golf course, Boerne", "Fair Oaks golf course"]);
    assert.deepEqual(searchPlan("The Country Club"), ["The Country Club"]);
    assert.deepEqual(await searchCourses(db, "x"), []);
    assert.equal(asked.length, 0);
  });

  test("a neighbor under another name does not end the search, and goes last", async () => {
    answers["Pebble Beach Golf Links"] = [place("The Links at Spanish Bay", { osm_id: 2 })];
    answers["Pebble Beach golf course"] = [place("Pebble Beach Golf Links", { osm_id: 3 })];
    assert.deepEqual((await searchCourses(db, "Pebble Beach Golf Links")).map((h: { osmId: number }) => h.osmId), [3, 2]);
  });

  test("says so when it is off or down, and does not save the failure", async () => {
    await assert.rejects(searchCourses(db, "Erin Hills", { url: "off" }), CourseLookupError);
    globalThis.fetch = (async () => new Response("", { status: 503 })) as typeof fetch;
    const log = console.error; console.error = () => {};
    await assert.rejects(searchCourses(db, "Erin Hills"), CourseLookupError);
    console.error = log;
    assert.equal((await db.query("select 1 from golf_lookup_cache")).rowCount, 0);
  });
});

test("after logging in, only admin pages on this site", async () => {
  // auth.ts imports SvelteKit, so take the function out of the file.
  const src = readFileSync("web/src/lib/server/auth.ts", "utf8");
  const body = src.slice(src.indexOf("export function safeNext")).replace("export ", "").replace("next: string | null | undefined): string", "next)");
  const safeNext = new Function("LOGIN", `${body}; return safeNext;`)("/music/admin");
  for (const ok of ["/admin", "/admin/golf/12?x=1", "/music/admin/edit?album=abc"]) assert.equal(safeNext(ok), ok);
  for (const bad of [null, "", "/", "/music", "/administrator", "https://evil.com/admin", "//evil.com/admin", "/\\evil.com/admin", "/admin/../music", "/admin/..//evil.com", "/music/admin", "javascript:alert(1)"]) assert.equal(safeNext(bad), "/admin", String(bad));
});
