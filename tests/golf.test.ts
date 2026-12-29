/** Migrations 018 and 019, the golf import, the course lookup and saving in admin, on the local Docker Postgres. */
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
  for (const file of ["018_golf", "019_golf_admin"]) await db.query(readFileSync(`migrations/${file}.sql`, "utf8"));
});
after(() => db.end());
beforeEach(() => db.query("truncate golf_courses, golf_architects, golf_imports, golf_lookup_cache, golf_ranking_editions, golf_wishlist_picks restart identity cascade"));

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

describe("admin", () => {
  let web: any, rules: any, pool: pg.Pool;
  before(async () => {
    const files = ["../web/src/lib/server/golf-courses.ts", "../web/src/lib/golf/course.ts"];
    [web, rules] = await Promise.all(files.map((f) => import(f)));
    pool = new pg.Pool({ connectionString: `${SERVER}/${DB}`, options: "-c search_path=public" });
  });
  after(() => pool.end());

  const NOW = new Date("2026-12-27T12:00:00Z");
  const sent = (over = {}) => ({
    name: " Yale  Golf Course ", formerNames: [], city: "New Haven", region: "CT", country: "US",
    position: { lat: 41.32, lng: -72.98, source: "osm", osmType: "way", osmId: 5, bbox: [-73, 41.3, -72.9, 41.4] },
    played: { year: 2022, month: 6, day: 30 }, architects: ["Seth Raynor", "C.B. Macdonald", "seth raynor"],
    usOpenYears: [2005, 1999], pgaTourSite: false, collegeHome: "Yale", closed: false, aerialHidden: false, privateNote: " with Sam ", ...over,
  });
  const read = (over = {}) => web.readCourse(sent(over), NOW);

  test("add, open, edit and delete", async () => {
    const { id, count } = await web.addCourse(pool, read());
    assert.equal(count, 1);
    const saved = await web.loadCourse(pool, id);
    assert.deepEqual(saved, read());
    assert.deepEqual([saved.name, saved.architects, saved.usOpenYears, saved.privateNote], ["Yale Golf Course", ["Seth Raynor", "C.B. Macdonald"], [1999, 2005], "with Sam"]);

    await web.updateCourse(pool, id, read({ name: "The Course at Yale", formerNames: ["Yale Golf Course"], architects: ["cb macdonald"], played: { year: 2022, month: null, day: null }, position: { lat: 41.3, lng: -73, source: "manual" } }));
    const [row] = await all();
    assert.deepEqual([row.slug, row.name, row.played_month, row.location_source, row.osm_id, row.bbox], ["yale-golf-course", "The Course at Yale", null, "manual", null, null]);
    // the spelling already there is used, and a name nobody needs any more goes
    assert.deepEqual((await db.query("select name from golf_architects")).rows, [{ name: "C.B. Macdonald" }]);

    await db.query("insert into golf_milestones values (1, $1)", [id]);
    await web.deleteCourse(pool, id);
    for (const t of ["courses", "architects", "course_architects", "milestones"]) assert.equal((await db.query(`select 1 from golf_${t}`)).rowCount, 0, t);
    await assert.rejects(web.updateCourse(pool, id, read()), web.CourseGone);
  });

  test("asks about a look-alike, and saving twice does not add it twice", async () => {
    const first = await web.addCourse(pool, read());
    await assert.rejects(web.addCourse(pool, read()), web.CourseLooksAdded);
    const nearby = read({ name: "Another Course", position: { lat: 41.33, lng: -72.98, source: "manual" } });
    await assert.rejects(web.addCourse(pool, nearby), web.CourseLooksAdded);
    assert.equal((await web.addCourse(pool, nearby, [first.id])).count, 2);
    const both = await Promise.allSettled([1, 2].map(() => web.addCourse(pool, read({ name: "Far", position: { lat: 30, lng: -95, source: "manual" } }))));
    assert.deepEqual(both.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
    assert.equal((await all()).length, 3);
  });

  test("slugs stay free, whatever the name", async () => {
    for (let i = 0; i < 4; i++) await web.addCourse(pool, read({ position: { lat: 41 + i, lng: -73, source: "manual" }, architects: ["井上 誠一"] }), [1, 2, 3]);
    await web.addCourse(pool, read({ name: "川奈", city: "", region: "JP", country: "JP", architects: ["上田 治"], position: { lat: 34.9, lng: 139.1, source: "manual" } }));
    assert.deepEqual((await all()).map((c) => c.slug), ["yale-golf-course", "yale-golf-course-new-haven", "yale-golf-course-new-haven-ct", "yale-golf-course-2", "jp"]);
    assert.equal((await db.query("select 1 from golf_architects")).rowCount, 2);
  });

  test("refuses what it can't save, and says what is missing", () => {
    const refuses = (over: object, message: RegExp) => assert.throws(() => read(over), (e: Error) => e instanceof web.CourseError && message.test(e.message), JSON.stringify(over));
    refuses({ name: " " }, /name/);
    refuses({ region: "XX" }, /state or country/);
    refuses({ position: null }, /coordinates/);
    refuses({ position: { lat: 91, lng: 0, source: "manual" } }, /coordinates/);
    refuses({ position: { lat: "41", lng: -72 } }, /coordinates/);
    refuses({ played: null }, /date/);
    refuses({ played: { year: 2022, month: 2, day: 30 } }, /date/);
    refuses({ played: { year: 2022, month: null, day: 3 } }, /date/);
    refuses({ played: { year: 2027, month: null, day: null } }, /future/);
    refuses({ usOpenYears: null }, /US Open/);
    refuses({ usOpenYears: ["2005; drop table"] }, /US Open/);
    refuses({ collegeHome: " " }, /school/);
    refuses({ privateNote: "x".repeat(1001) }, /note/);
    refuses({ name: "x".repeat(201) }, /too long/);
    for (const junk of [null, 5, "x", []]) assert.throws(() => web.readCourse(junk), web.CourseError);
    // the evening of the 27th in America is the 28th on the server, and the other way round
    assert.ok(read({ played: { year: 2026, month: 12, day: 28 } }));
  });

  test("pasted coordinates", () => {
    const at = (s: string) => { const r = rules.parseCoordinates(s); return "error" in r ? null : [r.lat, r.lng]; };
    for (const ok of ["43.2449, -88.4018", " (43.2449,-88.4018) ", "43.2449 -88.4018", "43.2449° N, 88.4018° W"]) assert.deepEqual(at(ok), [43.2449, -88.4018], ok);
    for (const bad of ["", "43.2449", "Erin Hills", "91.123, 10.123", "-88.4018, 43.2449, 5", "10.123, 181.123", "43, -88"]) assert.equal(at(bad), null, bad);
  });

  test("CA is California or Canada, and names compare without the usual words", async () => {
    const places: string = "../web/src/lib/golf/places.ts";
    const { regionKey, fromRegionKey, placeName } = await import(places);
    for (const r of [{ region: "CA", country: "US" }, { region: "CA", country: "CA" }]) assert.deepEqual(fromRegionKey(regionKey(r)), r);
    assert.equal(regionKey({ region: "PR", country: "US" }), "PR");
    assert.equal(regionKey({ region: "", country: "US" }), "");
    assert.equal(placeName({ city: "Saint-Omer", region: "FR", country: "FR" }), "Saint-Omer, France");
    assert.equal(rules.nameKey("The Yale Golf Club"), rules.nameKey("Yale Golf Course"));
    assert.notEqual(rules.nameKey("The Golf Club"), "");
    assert.equal(rules.whenPlayed({ year: 2026, month: 7 }), "Jul 2026");
  });
});

describe("photos", () => {
  let photos: any, web: any, jpeg: any, pool: pg.Pool;
  const realFetch = globalThis.fetch, realError = console.error;
  const files = new Map<string, Uint8Array>();
  let broken = false;
  const bucket = {
    async put(k: string, v: Uint8Array) { if (broken) throw new Error("down"); files.set(k, v); },
    async delete(ks: string[]) { if (broken) throw new Error("down"); ks.forEach((k) => files.delete(k)); },
    async get() { return null; },
  };
  before(async () => {
    const paths = ["golf-photos", "golf-courses"].map((f) => `../web/src/lib/server/${f}.ts`);
    [photos, web, jpeg] = await Promise.all([...paths, "../web/src/lib/golf/jpeg.ts"].map((f) => import(f)));
    pool = new pg.Pool({ connectionString: `${SERVER}/${DB}`, options: "-c search_path=public" });
  });
  after(() => pool.end());
  beforeEach(() => { files.clear(); broken = false; console.error = () => {}; });
  afterEach(() => { globalThis.fetch = realFetch; console.error = realError; });

  const part = (marker: number, body: string | number[]) => {
    const b = typeof body === "string" ? [...Buffer.from(body, "latin1")] : body;
    return [0xff, marker, (b.length + 2) >> 8, (b.length + 2) & 255, ...b];
  };
  const frame = (w: number, h: number) => part(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]);
  const picture = (extra: number[] = [], { w = 1600, h = 900, size = 7000, tail = [] as number[] } = {}) =>
    new Uint8Array([0xff, 0xd8, ...part(0xe0, "JFIF\0abc"), ...extra, ...frame(w, h), ...part(0xda, [0]), ...new Array(size).fill(7), 0xff, 0xd9, ...tail]);
  const fields = (over = {}) => web.readCourse({
    name: "Erin Hills", formerNames: [], city: "Hartford", region: "WI", country: "US", position: { lat: 43.24, lng: -88.4, source: "manual" },
    played: { year: 2022, month: null, day: null }, architects: [], usOpenYears: [], ...over,
  });
  const usgs = (answer: () => Response) => { const asked: URL[] = []; globalThis.fetch = (async (u: string) => { asked.push(new URL(u)); return answer(); }) as typeof fetch; return asked; };
  const image = () => new Response(picture([], { w: 816, h: 360 }), { headers: { "content-type": "image/jpeg" } });
  const keys = async (id: number) => web.loadPictures(pool, id);

  test("a photo with a location, a comment or an attachment is refused, and stripping fixes it", () => {
    assert.equal(jpeg.jpegProblem(picture()), "");
    assert.equal(jpeg.jpegProblem(picture(part(0xe2, "ICC_PROFILE\0x"))), "");
    for (const hidden of [part(0xe1, "Exif\0\0GPS"), part(0xe1, "http://ns.adobe.com/xap/1.0/\0"), part(0xe2, "MPF\0"), part(0xed, "Photoshop"), part(0xfe, "comment")]) {
      assert.match(jpeg.jpegProblem(picture(hidden)), /hidden/);
      assert.deepEqual(jpeg.stripJpeg(picture(hidden)), picture());
    }
    assert.match(jpeg.jpegProblem(picture([], { tail: [...Buffer.from("video")] })), /hidden/);
    assert.match(jpeg.jpegProblem(new Uint8Array(Buffer.from("\x89PNG\r\n"))), /JPEG/);
    assert.match(jpeg.jpegProblem(new Uint8Array(Buffer.from("<svg onload=alert(1)>"))), /JPEG/);
    assert.match(jpeg.jpegProblem(picture([], { w: 1601 })), /large/);
    assert.match(jpeg.jpegProblem(picture([], { size: 500_001 })), /large/);
  });

  test("replacing or removing a photo leaves one file or none, and a failed save leaves nothing behind", async () => {
    const add = (key: string | null) => web.addCourse(pool, fields(), [], key);
    const { id } = await photos.withPhoto(bucket, new Blob([picture()]), add);
    const first = (await keys(id)).photo;
    assert.ok(photos.isPhotoKey(first) && files.has(first));
    await assert.rejects(photos.withPhoto(bucket, new Blob([picture()]), add), web.CourseLooksAdded);
    assert.deepEqual([...files.keys()], [first]);

    const change = (photo?: string | null) => web.updateCourse(pool, id, fields(), photo);
    assert.deepEqual(await change(), { unused: [], moved: false });
    const done = await photos.withPhoto(bucket, new Blob([picture()]), change);
    assert.deepEqual(done.unused, [first]);
    await photos.discard(bucket, done.unused);
    assert.deepEqual([...files.keys()], [(await keys(id)).photo]);
    await photos.discard(bucket, (await change(null)).unused);
    assert.equal(files.size, 0);

    broken = true;
    await assert.rejects(photos.withPhoto(bucket, new Blob([picture()]), change), web.CourseError);
    await photos.discard(bucket, ["photo-x"]);
    assert.equal((await keys(id)).photo, null);
  });

  test("the aerial shows the whole outline without stretching it", () => {
    const shape = ([w, s, e, n]: number[]) => ((e - w) * Math.cos((((s + n) / 2) * Math.PI) / 180)) / (n - s);
    const wide = [-88.42, 43.24, -88.38, 43.245], tall = [-88.401, 43.23, -88.399, 43.26];
    for (const bbox of [wide, tall, null, [-88.4, 43.24, -88.3999, 43.2401]]) {
      const f = photos.aerialFrame({ lat: 43.24, lng: -88.4, bbox });
      assert.ok(Math.abs(shape(f) - 816 / 360) < 0.01, String(shape(f)));
      if (bbox === wide || bbox === tall) assert.ok(f[0] < bbox[0] && f[1] < bbox[1] && f[2] > bbox[2] && f[3] > bbox[3]);
      else assert.ok(Math.abs((f[3] - f[1]) * 111320 - (1500 * 360) / 816) < 2);
    }
  });

  test("an aerial is fetched, replaced, dropped when the pin moves and deleted with the course", async () => {
    const { id } = await web.addCourse(pool, fields());
    const asked = usgs(image);
    const first = await photos.refreshAerial(pool, bucket, id);
    assert.equal(asked[0].searchParams.get("size"), "816,360");
    const second = await photos.refreshAerial(pool, bucket, id);
    assert.deepEqual([[...files.keys()], (await keys(id)).aerial], [[second], second]);
    assert.notEqual(first, second);
    const moved = await web.updateCourse(pool, id, fields({ position: { lat: 43.3, lng: -88.4, source: "manual" } }));
    assert.deepEqual([moved, (await keys(id)).aerial], [{ unused: [second], moved: true }, null]);
    const third = await photos.refreshAerial(pool, bucket, id);
    assert.deepEqual(await web.deleteCourse(pool, id), [null, third]);
  });

  test("a bad answer, or a course abroad, keeps things as they were", async () => {
    const { id } = await web.addCourse(pool, fields());
    const fails = () => assert.rejects(photos.refreshAerial(pool, bucket, id), photos.AerialError);
    for (const answer of [
      () => new Response("", { status: 503 }), () => Response.json({ error: {} }), () => { throw new Error("timeout"); },
      () => new Response(picture([], { size: 100 }), { headers: { "content-type": "image/jpeg" } }),
    ]) { usgs(answer); await fails(); }
    usgs(image); broken = true; await fails(); broken = false;
    await web.updateCourse(pool, id, fields({ region: "FR", country: "FR" }));
    await fails();
    assert.deepEqual([files.size, (await keys(id)).aerial], [0, null]);
    await assert.rejects(photos.refreshAerial(pool, bucket, 999), web.CourseGone);
  });
});

describe("rankings", () => {
  let r: any, web: any, courses: any, pool: pg.Pool;
  before(async () => {
    const files = ["../web/src/lib/golf/rankings.ts", "../web/src/lib/server/golf-rankings.ts", "../web/src/lib/server/golf-courses.ts"];
    [r, web, courses] = await Promise.all(files.map((f) => import(f)));
    pool = new pg.Pool({ connectionString: `${SERVER}/${DB}`, options: "-c search_path=public" });
  });
  after(() => pool.end());

  const lines = (over: Record<number, string> = {}) => Array.from({ length: 100 }, (_, i) => over[i + 1] ?? `${i + 1}. Links Number ${i + 1}, Town, TX`);
  const ranked = (over: Record<number, string> = {}) => r.readList(lines(over).join("\n")).ranked;
  const mine = (id: number, name: string, city: string, region: string, formerNames: string[] = []) => ({ id, name, formerNames, city, region, country: "US" });
  const edition = (name: string, over: Record<number, string> = {}, matches: number[][] = [], list = "public") => web.readEdition({ list, edition: name, ranked: ranked(over), matches });
  const add = (name: string, city: string, region: string) => courses.addCourse(pool, {
    name, formerNames: [], city, region, country: "US", position: { lat: 43, lng: -88, source: "manual", osmType: null, osmId: null, bbox: null },
    played: { year: 2022, month: null, day: null }, architects: [], usOpenYears: [], pgaTourSite: false, collegeHome: null, closed: false, aerialHidden: false, privateNote: "",
  }, [1, 2, 3]);

  test("reads one course a line, with or without a city", () => {
    const got = r.readList("1. Erin Hills, WI\n 2)  Sand Valley: The Lido, Nekoosa, Wis.\r\n\n3. Trails, North, Bandon, Oregon\n#4. 18 Mile Creek, Hamburg, N.Y.");
    assert.deepEqual(got.ranked, [
      { rank: 1, name: "Erin Hills", city: "", region: "WI" }, { rank: 2, name: "Sand Valley: The Lido", city: "Nekoosa", region: "WI" },
      { rank: 3, name: "Trails, North", city: "Bandon", region: "OR" }, { rank: 4, name: "18 Mile Creek", city: "Hamburg", region: "NY" },
    ]);
    assert.equal(got.missing.length, 96);
  });

  test("reads text copied from Golf Digest's page and ignores the rest", () => {
    const page = `America's 100 Greatest Public Courses\nBy Golf Digest editors, 2025\n${lines().map((_, i) => `
${i + 1}. (${i ? i + 3 : "NR"}) Course ${i + 1}: Lake
Private
Photo by Someone, Getty Images
Dunes, ${i % 2 ? "OR" : "Wisconsin"}
4.8
${i + 2} Panelists
The 7.5-mile walk was voted No. 1. in 1999, and players in Bandon, OR
Explore our complete review`).join("\n")}`;
    const got = r.readList(page);
    assert.deepEqual([got.missing, got.repeated, got.placeless], [[], [], []]);
    assert.deepEqual([got.ranked[0], got.ranked[99]], [{ rank: 1, name: "Course 1: Lake", city: "Dunes", region: "WI" }, { rank: 100, name: "Course 100: Lake", city: "Dunes", region: "OR" }]);
    assert.deepEqual(r.readList("10.\nErin Hills\nHartford, WI").ranked, [{ rank: 10, name: "Erin Hills", city: "Hartford", region: "WI" }]);
  });

  test("points out what is missing, repeated or without a state", () => {
    const got = r.readList(lines({ 7: "Links Number 7, TX", 20: "19. Again, TX", 50: "50. Nowhere", 100: "101. Too many, TX" }).join("\n"));
    assert.deepEqual([got.missing, got.repeated, got.placeless], [[7, 20, 100], [19], [50]]);
  });

  test("finds my courses, asks when unsure, and never confuses neighbors", () => {
    const list = r.readList([
      "1. Arcadia Bluffs G.C. (South), Arcadia, MI", "2. Arcadia Bluffs Golf Club: Bluffs Course, Arcadia, MI", "3. Big Cedar Lodge: Ozarks National, Hollister, MO",
      "4. The Loop Black Course at Forest Dunes, Roscommon, MI", "5. Forest Dunes Golf Club, Roscommon, MI", "6. The Country Club: The Main Course, Brookline, MA",
      "7. Yale Golf Course, New Haven, FL", "8. Dallas National Golf Club, Dallas, TX", "9. Doral: Gold, Miami, FL", "10. Raven, Huntsville, TX",
    ].join("\n")).ranked;
    const got = r.matchList(list, [
      mine(1, "Arcadia Bluffs Golf Club (Bluffs)", "Arcadia", "MI"), mine(2, "Arcadia Bluffs Golf Club (South)", "Arcadia", "MI"), mine(3, "Ozarks National Golf Course", "Hollister", "MO"),
      mine(4, "Forest Dunes Golf Club", "Roscommon", "MI"), mine(5, "The Country Club", "Brookline", "MA"), mine(6, "Yale Golf Course", "New Haven", "CT"),
      mine(7, "The Golf Club of Dallas", "Dallas", "TX"), mine(8, "Trump Doral (Silver)", "Miami", "FL"), mine(9, "Bearkat Course", "Huntsville", "TX", ["The Raven Golf Club"]),
    ]);
    assert.deepEqual([...got].map(([rank, m]: any) => [rank, m.sure, m.maybe]), [
      [1, 2, []], [2, 1, []], [3, 3, []], [4, null, []], [5, 4, []], [6, null, [5]], [7, null, []], [8, null, []], [9, null, []], [10, 9, []],
    ]);
    // two ranks for one course: ask about both
    const twice = r.matchList(r.readList("1. Yale, CT\n2. The Course at Yale, CT").ranked, [mine(6, "Yale Golf Course", "New Haven", "CT")]);
    assert.deepEqual([...twice.values()], [{ sure: null, maybe: [6] }, { sure: null, maybe: [6] }]);
  });

  test("editions: names, order and the reminder", () => {
    assert.deepEqual(["2025-26", "2099-00", "2027", "2025-27", "25-26", ""].map(r.startYear), [2025, 2099, 2027, null, null, null]);
    assert.equal(r.nextEdition(2025), "2027-28");
    const newest = [{ list: "public", edition: "2025-26", startYear: 2025 }, { list: "overall", edition: "2026-27", startYear: 2026 }];
    assert.deepEqual(r.maybeReplaced(newest, 2026), []);
    assert.deepEqual(r.maybeReplaced(newest, 2027), ["The 2025-26 public list may have been replaced. Check Golf Digest."]);
  });

  test("saves only a whole list, once, and remembers the answers", async () => {
    const { id } = await add("The Country Club", "Brookline", "MA");
    const list = { 6: "6. The Country Club: The Main Course, Brookline, MA" };
    const short = { list: "public", edition: "2023-24", ranked: ranked().slice(1), matches: [] };
    assert.throws(() => web.readEdition(short), /ranks 1 to 100/);
    assert.throws(() => edition("2023-24", {}, [[1, id], [2, id]]), /two ranks/);
    await assert.rejects(web.saveEdition(pool, edition("2023-24", list, [[6, 999]])), /has been deleted/);
    assert.deepEqual(await web.loadEditions(pool), []);
    const old = await web.saveEdition(pool, edition("2023-24", list, [[6, id]]));
    await assert.rejects(web.saveEdition(pool, edition("2023-24")), /here already/);
    const now = await web.saveEdition(pool, edition("2025-26", list));
    assert.deepEqual((await web.loadEditions(pool)).map((e: any) => [e.edition, e.played, e.newest]), [["2025-26", 0, true], ["2023-24", 1, false]]);

    const [again] = r.matchList(ranked(list).slice(5, 6), await courses.loadCourses(pool), new Map(await web.loadKnown(pool))).values();
    assert.equal(again.sure, id);
    await web.updateMatches(pool, now.id, [[6, id]]);
    assert.equal((await web.loadEntries(pool, now.id))[5].courseId, id);
    await web.updateMatches(pool, now.id, [[9, id]]);
    assert.deepEqual((await web.loadEntries(pool, now.id)).filter((e: any) => e.courseId).map((e: any) => e.rank), [9]);

    // deleting a course or an edition leaves the rest
    await courses.deleteCourse(pool, id);
    assert.deepEqual((await web.loadEditions(pool)).map((e: any) => e.played), [0, 0]);
    await web.deleteEdition(pool, old.id);
    assert.equal((await db.query("select 1 from golf_ranking_entries")).rowCount, 100);
  });

  test("a course added later takes its rank, unless it is only a guess", async () => {
    await web.saveEdition(pool, edition("2025-26", { 1: "1. Pebble Beach Golf Links, Pebble Beach, CA", 2: "2. The Loop at Dunes, Roscommon, MI" }));
    await web.saveEdition(pool, edition("2023-24", { 4: "4. Pebble Beach Golf Links, Pebble Beach, CA" }));
    const pebble = await add("Pebble Beach Golf Links", "Pebble Beach", "CA");
    assert.deepEqual(pebble.ranks, [{ list: "public", edition: "2025-26", rank: 1 }]);
    assert.deepEqual((await add("Dunes Golf Club", "Roscommon", "MI")).ranks, []);
    assert.deepEqual((await web.loadEditions(pool)).map((e: any) => e.played), [1, 1]);
  });

  test("positions: a course the map lacks falls back to its resort", async () => {
    await web.saveEdition(pool, edition("2025-26", { 1: "1. Baltusrol Golf Club: Lower, Springfield, NJ", 2: "2. Big Cedar Lodge: Payne's Valley, Hollister, MO" }));
    const asked: string[] = [];
    const search = async (text: string) => { asked.push(text.replace(/ +/g, " ")); return text === "Baltusrol Golf Club" ? [{ name: text, region: "NJ", city: "Springfield", country: "US", lat: 40, lng: -74 }] : []; };
    assert.equal((await web.findNextPlace(pool, search)).found, "Baltusrol Golf Club");
    assert.equal((await web.findNextPlace(pool, search)).found, null);
    assert.deepEqual(asked, ["Baltusrol Golf Club Lower", "Baltusrol Golf Club", "Big Cedar Lodge Payne's Valley", "Payne's Valley", "Big Cedar Lodge"]);
  });

  test("positions: once a course, kept for the next edition, and it can stop and carry on", async () => {
    const id = (await add("Links Number 3", "Town", "TX")).id;
    await web.saveEdition(pool, edition("2025-26", {}, [[3, id]]));
    await web.saveEdition(pool, edition("2025-26", { 100: "100. Pine Valley, Pine Valley, NJ" }, [[3, id]], "overall"));
    const wanted = await web.loadWanted(pool);
    assert.equal(wanted.length, 100); // 99 public ones, shared with the other list, and Pine Valley
    const hit = (name: string, region: string, lat: number, city = "Town") => ({ name, region, city, country: "US", lat, lng: -90 });
    const asked: string[] = [];
    const search = async (text: string, city: string) => { asked.push(`${text}|${city}`); return asked.length === 1 ? [hit("Links Number 1", "OK", 1), hit("Links Number 1", "TX", 2, "Elsewhere"), hit("Links Number 1", "TX", 3)] : [hit("Other", "TX", 4)]; };
    assert.deepEqual(await web.findNextPlace(pool, search), { name: "Links Number 1", found: "Links Number 1", left: 99 });
    assert.deepEqual(await web.findNextPlace(pool, search), { name: "Links Number 2", found: null, left: 98 });
    await assert.rejects(web.findNextPlace(pool, async () => { throw new Error("down"); }), /down/);
    assert.deepEqual(asked, ["Links Number 1|Town Texas", "Links Number 2|Town Texas"]);
    const after = await web.loadWanted(pool);
    assert.deepEqual(after.slice(0, 3).map((w: any) => [w.rank, w.lat, w.checked]), [[1, 3, true], [2, null, true], [4, null, false]]);
    await web.setPlace(pool, after[1].key, { lat: 31, lng: -91 });
    await assert.rejects(web.setPlace(pool, "nothing|TX", { lat: 31, lng: -91 }), /isn’t on a list/);
    await web.saveEdition(pool, edition("2027-28"));
    assert.deepEqual((await web.loadWanted(pool)).slice(0, 3).map((w: any) => [w.rank, w.lat]), [[1, 3], [2, 31], [3, null]]);
  });
});

describe("top 10, milestones and wishlist", () => {
  let web: any, rules: any, pool: pg.Pool, ids: number[];
  before(async () => {
    [web, rules] = await Promise.all(["../web/src/lib/server/golf-highlights.ts", "../web/src/lib/golf/highlights.ts"].map((f) => import(f)));
    pool = new pg.Pool({ connectionString: `${SERVER}/${DB}`, options: "-c search_path=public" });
    await db.query("create table if not exists reviews (id int)");
  });
  after(() => pool.end());
  beforeEach(async () => {
    await importCourses(db, new Map(Array.from({ length: 12 }, (_, i) => [`${i}`, course({ name: `Links ${i}`, played_year: 2012 + Math.floor(i / 3) })])));
    ids = (await all()).map((c) => c.id);
  });

  test("the top 10 saves in any order, with gaps, and all or nothing", async () => {
    const top = [ids[3], null, ids[1], null, null, null, null, null, null, ids[0]];
    await web.saveTopTen(pool, top);
    assert.deepEqual(await web.loadTopTen(pool), top);
    const swapped = [ids[1], ids[3], ids[0], ...Array(7).fill(null)];
    await web.saveTopTen(pool, swapped);
    for (const [bad, message] of [[[ids[1], ids[1], ...Array(8).fill(null)], /twice/], [[9999, ...Array(9).fill(null)], /deleted/]] as const) await assert.rejects(web.saveTopTen(pool, bad), message);
    for (const bad of [null, [], [1], Array(10).fill("1"), Array(11).fill(null)]) assert.throws(() => web.saveTopTen(pool, bad), /ten places/);
    assert.deepEqual(await web.loadTopTen(pool), swapped);
    await db.query("delete from golf_courses where id = $1", [ids[3]]);
    assert.deepEqual((await web.loadTopTen(pool)).slice(0, 3), [ids[1], null, ids[0]]);
  });

  test("milestones: the year each falls in, swapping, and what is refused", async () => {
    const years = (await all()).map((c) => c.played_year).reverse();
    assert.deepEqual([1, 3, 4, 12, 13].map((n) => rules.yearOf(n, years)), [2012, 2012, 2013, 2015, undefined]);
    await web.saveMilestones(pool, [[1, ids[0]], [50, ids[1]]]);
    await web.saveMilestones(pool, [[50, ids[0]], [1, ids[1]]]);
    assert.deepEqual(await web.loadMilestones(pool), [[1, ids[1]], [50, ids[0]]]);
    await assert.rejects(web.saveMilestones(pool, [[1, ids[0]], [50, ids[0]]]), /twice/);
    for (const bad of [null, {}, [[2, ids[0]]], [[1, ids[0]], [1, ids[1]]], [[1]]]) assert.throws(() => web.saveMilestones(pool, bad), /aren’t milestones/);
    await web.saveMilestones(pool, []);
    assert.deepEqual(await web.loadMilestones(pool), []);
  });

  test("wishlist: newest first, undo goes back to its place, no repeats", async () => {
    const pick = (name: string, over = {}) => web.readPick({ name, city: "Town", region: "GB", country: "GB", lat: 56, lng: -2, id: 7, ...over });
    for (const n of ["One", "Two", "Three"]) await web.addPick(pool, pick(n));
    const names = async () => (await web.loadPicks(pool)).map((p: any) => p.name);
    assert.deepEqual(await names(), ["Three", "Two", "One"]);
    const two = (await web.loadPicks(pool))[1];
    await web.removePick(pool, two.id);
    await web.removePick(pool, two.id);
    await web.addPick(pool, web.readPick(two));
    assert.deepEqual(await names(), ["Three", "Two", "One"]);
    await assert.rejects(web.addPick(pool, pick("The Two Golf Club")), /on your wishlist already/);
    await assert.rejects(web.addPick(pool, pick("Links 3", { region: "WI", country: "US" })), /played Links 3 already/);
    for (const [over, message] of [[{ name: " " }, /name/], [{ region: "ZZ", country: "US" }, /state/], [{ lat: null }, /position/], [{ lng: "1" }, /position/]] as const) assert.throws(() => pick("Four", over), message);
  });

  test("the admin home counts what is there", async () => {
    await web.saveTopTen(pool, [ids[0], ...Array(9).fill(null)]);
    await db.query("update golf_courses set photo_key = 'x' where id = $1", [ids[0]]);
    assert.deepEqual(await web.loadSummary(pool), { courses: 12, noArchitect: 12, noPhoto: 11, year: 2015, inYear: 3, top: 1, milestones: [], picks: 0, editions: [], reviews: 0 });
    await db.query("truncate golf_courses cascade");
    const none = await web.loadSummary(pool);
    assert.deepEqual([none.courses, none.year, none.inYear], [0, null, 0]);
  });
});

const pub: string = "../web/src/lib/server/golf-public.ts";
const { loadPublicGolf } = await import(pub);
const load = (now?: Date) => loadPublicGolf(async (text: string) => (await db.query(text)).rows, now);

describe("the public page's data", () => {
  test("never holds the exact day, the note, where the pin came from, or any new column", async () => {
    await importCourses(db, new Map([["a", course({ played_month: 6, played_day: 23, private_note: "SECRET-NOTE", location_source: "my_maps", osm_type: null, osm_id: null })]]));
    const sent = await load();
    assert.deepEqual(Object.keys(sent).sort(), ["courses", "latest", "milestones", "picks", "thisYear", "top100"]);
    assert.deepEqual(Object.keys(sent.courses[0]).sort(), [
      "aerial", "architects", "city", "closed", "collegeHome", "country", "formerNames", "lat", "lng", "month", "name", "pgaTourSite", "photo", "ranks", "region", "slug", "top10", "usOpenYears", "year"]);
    const text = JSON.stringify({ ...sent, thisYear: 0 });
    for (const secret of ["SECRET", "my_maps", "23"]) assert.ok(!text.includes(secret), secret);
  });

  test("the latest course: by date, never by guessing, and the order doesn't give away the day", async () => {
    assert.deepEqual([(await load()).courses, (await load()).latest], [[], null]);
    await importCourses(db, new Map([["a", course({ name: "Alpha", played_year: 2026 })], ["b", course({ name: "Beta", played_year: 2026 })]]));
    assert.equal((await load()).latest, null, "both only say 2026");
    await db.query("update golf_courses set played_month = 5, played_day = case name when 'Beta' then 20 else 3 end");
    const sent = await load();
    assert.equal(sent.latest, "beta");
    assert.deepEqual(sent.courses.map((c: { name: string }) => c.name), ["Alpha", "Beta"], "by name within a month");
  });

  test("an aerial hidden in admin isn't sent", async () => {
    await importCourses(db, new Map([["a", course({ name: "Alpha" })], ["b", course({ name: "Beta" })]]));
    await db.query("update golf_courses set aerial_key = 'aerial/x', aerial_hidden = name = 'Beta'");
    assert.deepEqual((await load()).courses.map((c: { aerial: string | null }) => c.aerial), ["aerial/x", null]);
  });

  test("rank now, best rank and the newest public list", async () => {
    await importCourses(db, new Map([["a", course({ name: "Alpha" })], ["b", course({ name: "Beta" })]]));
    await db.query("insert into golf_ranking_editions (list, edition, start_year) values ('public', '2023-24', 2023), ('public', '2025-26', 2025)");
    await db.query("insert into golf_ranking_entries (edition_id, rank, name, course_id) values (1, 9, 'Alpha', 1), (1, 80, 'Beta', 2), (2, 12, 'Alpha', 1), (2, 13, 'Other', null)");
    const sent = await load();
    assert.deepEqual(sent.courses.map((c: { ranks: unknown }) => c.ranks), [[{ list: "public", now: 12, best: 9 }], [{ list: "public", now: null, best: 80 }]]);
    assert.equal(sent.top100.edition, "2025-26");
    assert.deepEqual(sent.top100.courses.map((c: { slug: string | null }) => c.slug), ["alpha", null]);
  });
});

const lib = "../web/src/lib/golf/";
const { placeOf, roll } = await import(`${lib}hole-path.ts`);
const { DESKTOP, PHONE } = await import(`${lib}hole-points.ts`);
const { pace, listed, isState } = await import(`${lib}public.ts`);
const holeScript: string = "../web/scripts/hole-points.mjs";
const { trace, along, lineOf } = await import(holeScript);

describe("the hole", () => {
  test("the saved points follow the real line in both drawings, for every course", () => {
    for (const [file, points] of [["HoleDesktop.svelte", DESKTOP], ["HolePhone.svelte", PHONE]]) {
      const traced = trace(lineOf(file));
      for (let n = 0; n <= 500; n++) {
        const [x, y] = along(traced, n / 500);
        const p = placeOf(points, n);
        assert.ok(Math.hypot(p.x - x, p.y - y) < 0.25, `${file} at ${n}`);
      }
    }
  });

  test("at 500 the ball is in the hole, and it stays there", () => {
    const pin = placeOf(DESKTOP, 500);
    assert.ok(Math.hypot(pin.x - 937, pin.y - 151.1) < 0.2);
    assert.deepEqual(placeOf(DESKTOP, 501), pin);
    assert.match(roll(DESKTOP, 209, "x"), /100%\{transform:translate\(0\.0px,0\.0px\)\}/);
  });

  test("the words around it", () => {
    const years = [2012, ...Array(208).fill(2020)];
    assert.equal(pace(years, 2026), "At this pace, 500 comes in 2045");
    assert.equal(pace([2026], 2026), "At this pace, 500 comes in 2525");
    assert.equal(pace(Array.from({ length: 501 }, (_, i) => 2000 + Math.floor(i / 20)), 2026), "500 came in 2024");
    assert.equal(pace([], 2026), "");
    assert.deepEqual([listed(["A"]), listed(["A", "B"]), listed(["A", "B", "C", "D"])], ["A", "A and B", "A, B and 2 more"]);
    assert.ok(!isState({ region: "DC", country: "US" }) && !isState({ region: "CA", country: "CA" }));
  });
});

const { byArchitect, countBy, farthest, perYear } = await import(`${lib}public.ts`);
const { NOTHING, readFilters, writeFilters } = await import(`${lib}filters.ts`);

describe("the chart, the boards and the address", () => {
  test("counts", () => {
    assert.deepEqual(perYear([{ year: 2023 }, { year: 2023 }, { year: 2025 }], 2026).map((y: { value: number }) => y.value), [2, 0, 1, 0]);
    assert.deepEqual(perYear([], 2026), []);
    assert.deepEqual(byArchitect([{ architects: ["B", "A"] }, { architects: ["B"] }, { architects: [] }]), [{ name: "B", count: 2 }, { name: "A", count: 1 }]);
    assert.deepEqual(countBy([{ region: "OH", country: "US" }, { region: "CA", country: "CA" }, { region: "CA", country: "US" }, { region: "CA", country: "US" }]).map((p: { country: string; count: number }) => [p.country, p.count]), [["US", 2], ["CA", 1], ["US", 1]]);
  });

  test("filters survive a trip through the address; nonsense is dropped", () => {
    const f = { ...NOTHING, q: "bear & co", place: "US-TX", architect: "Robert Trent Jones Sr.", from: 2015, to: 2019, badge: "us-open", view: "all", sort: "oldest", page: 3 };
    assert.deepEqual(readFilters(new URLSearchParams(writeFilters(f))), f);
    assert.equal(writeFilters(NOTHING), "");
    assert.deepEqual(readFilters(new URLSearchParams("place=ZZ&from=x&to=99&view=hm&other=1&badge=toString&page=-2&sort=up")), NOTHING);
    assert.equal(readFilters(new URLSearchParams("from=2020&to=2016")).from, 2016);
  });
});

const pins = await import(`${lib}pins.ts`);
const { fits, byDate, chipsOf, wished, wishlistIn } = await import(`${lib}filters.ts`);
const { badgesOf } = await import(`${lib}badges.ts`);

describe("the table", () => {
  const c = (over = {}) => ({ slug: "a", name: "Memorial Park", formerNames: ["Old Muny"], city: "Houston", region: "TX", country: "US", year: 2016, month: null, architects: ["Tom Doak"],
    usOpenYears: [], pgaTourSite: true, collegeHome: null, closed: false, top10: null, ranks: [], ...over });

  test("search looks at the name, old names, city, state and architect; every filter has to fit", () => {
    for (const q of ["", " memorial  PARK ", "muny", "houston", "tx", "texas doak"]) assert.ok(fits(c(), { ...NOTHING, q }), q);
    assert.ok(!fits(c(), { ...NOTHING, q: "memorial ohio" }));
    assert.ok(fits(c(), { ...NOTHING, q: "park", place: "US-TX", architect: "Tom Doak", from: 2016, to: 2016, badge: "pga-tour" }));
    for (const no of [{ place: "US-OH" }, { architect: "Doak" }, { from: 2017 }, { to: 2015 }, { badge: "closed" }]) assert.ok(!fits(c(), { ...NOTHING, ...no }));
  });

  test("order, chips and badges", () => {
    const list = [c({ name: "B", month: 5 }), c({ name: "A" }), c({ name: "C", month: 5 }), c({ name: "D", year: 2015, month: 12 })];
    const names = (x: { name: string }[]) => x.map((y) => y.name).join("");
    assert.deepEqual([names(byDate(list, false)), names(byDate(list, true))], ["BCAD", "DABC"]);
    assert.deepEqual(chipsOf({ ...NOTHING, q: " x ", place: "FR", from: 2015, to: 2015, badge: "us" }).map((x: { text: string }) => x.text), ["“x”", "France", "2015", "US Top 100"]);
    const b = badgesOf(c({ ranks: [{ list: "public", now: 10, best: 9 }, { list: "overall", now: null, best: 80 }], usOpenYears: [1999, 2005], pgaTourSite: false, closed: true }));
    assert.deepEqual(b.map((x: { text: string; rank?: string }) => x.text + (x.rank ?? "")), ["Public#10", "Former US Top 100", "US Open 1999, 2005", "Closed"]);
  });

  test("a place's wishlist: my picks, then the unplayed Top 100, once each", () => {
    const golf = { picks: [{ name: "Bandon Dunes Golf Course", city: "", region: "OR", country: "US", lat: 43, lng: -124 }], top100: { edition: "", courses: [
      { rank: 1, name: "Bandon Dunes", city: "", region: "OR", slug: null }, { rank: 2, name: "Pacific Dunes", city: "", region: "OR", slug: null }, { rank: 3, name: "Played", city: "", region: "OR", slug: "p" }] } };
    assert.deepEqual(wishlistIn("US-OR", golf), [{ name: "Bandon Dunes Golf Course", rank: null }, { name: "Pacific Dunes", rank: 2 }]);
    assert.deepEqual(wishlistIn("FR", golf), []);
  });

  test("the wishlist's pins: one for each place, none without a position", () => {
    const at = (name: string, lat: number | null, slug: string | null = null, region = "OR") => ({ rank: 1, name, city: "", region, lat, lng: lat && -124, slug });
    const golf = { picks: [{ name: "Old Macdonald", city: "", region: "OR", country: "US", lat: 43, lng: -124 }], top100: { edition: "", courses: [
      at("Old Macdonald Golf Course", 44), at("Old Macdonald", 45, null, "WI"), at("Sheep Ranch", 43), at("Lost", null), at("Played", 46, "played")] } };
    const sites = pins.wishSites(wished(golf));
    assert.deepEqual(sites.map((s: { places: { name: string }[] }) => s.places.map((p) => p.name)), [["Old Macdonald", "Sheep Ranch"], ["Old Macdonald"]]);
  });

  test("the farthest points: only in the US, and every course that shares the spot", () => {
    const at = (name: string, lat: number, lng: number, country = "US") => ({ name, lat, lng, country });
    const found = farthest([at("Paris", 60, 2, "FR"), at("Doral (Gold)", 25, -80), at("Doral (Blue)", 25, -80), at("Maine", 44, -69), at("Bay", 45, -84), at("Legacy", 36, -115)]);
    assert.deepEqual(found.map((f: { side: string; courses: { name: string }[] }) => [f.side, ...f.courses.map((c) => c.name)]),
      [["North", "Bay"], ["South", "Doral (Blue)", "Doral (Gold)"], ["East", "Maine"], ["West", "Legacy"]]);
    assert.deepEqual(farthest([at("Paris", 48, 2, "FR")]), []);
  });

  test("a half-made top 10 stays on the server", async () => {
    await importCourses(db, new Map(Array.from({ length: 10 }, (_, i) => [`${i}`, course({ name: `Course ${i}` })])));
    await db.query("update golf_courses set top10_rank = id where id < 10");
    assert.ok((await load()).courses.every((x: { top10: null }) => x.top10 === null));
    await db.query("update golf_courses set top10_rank = 10 where id = 10");
    assert.equal((await load()).courses.filter((x: { top10: number }) => x.top10).length, 10);
  });
});

const { MAX_ZOOM } = await import(`${lib}map-style.ts`);

describe("the map's pins", () => {
  const at = (slug: string, lng: number, lat: number, top10: number | null = null) => ({ slug, name: slug, lng, lat, top10 });
  const lay = (courses: object[], zoom: number, phone = false, selected: string | null = null) => pins.layoutPins(pins.sitesOf(courses), zoom, phone, selected);
  type P = { key: string; kind: string; courses: { slug: string }[]; x: number; y: number; hit: number; size: number; top: number | null };
  // c and d are nearer to each other than a pin is wide, even at the closest zoom
  const close = [at("a", -71.15, 42.31), at("b", -71.158, 42.311), at("c", -111.86, 33.83), at("d", -111.86005, 33.83005), at("e", -111.865, 33.835), at("f", -111.83, 33.84)];

  test("the flat world and back; fitting a box", () => {
    const [lng, lat] = pins.toLngLat(pins.toWorld(-95.4, 37.7));
    assert.ok(Math.abs(lng + 95.4) < 1e-9 && Math.abs(lat - 37.7) < 1e-9);
    const { zoom, center } = pins.fit([0.2, 0.3, 0.3, 0.35], 1136, 640);
    assert.ok(Math.abs(0.1 * pins.worldSize(zoom) - 1136 * 0.74) < 0.01);
    assert.ok(Math.abs(center.x - 0.25) < 1e-9);
    assert.equal(pins.fit([0.2, 0.3, 0.2, 0.3], 1136, 640).zoom, MAX_ZOOM, "one place");
  });

  test("neighbours join, a clubhouse stays one pin, and no course is lost or repeated", () => {
    const courses = [at("a", -95, 30), at("b", -95.1, 30), at("c", -80, 40), at("d", -80, 40)];
    const out: P[] = lay(courses, 3.6);
    assert.deepEqual(out.map((p) => [p.kind, p.courses.length]), [["group", 2], ["played", 2]]);
    assert.ok(pins.isShared(out[1]) && !pins.isShared(out[0]));
    for (const zoom of [1.8, 3, 4.5, 6.2, 8]) assert.deepEqual(lay(courses, zoom).flatMap((p: P) => p.courses.map((c) => c.slug)).sort(), ["a", "b", "c", "d"]);
  });

  test("a top 10 course never joins an ordinary group, only another top 10 one", () => {
    const out: P[] = lay([at("a", -95, 30), at("b", -95.1, 30), at("c", -95.05, 30, 4), at("d", -95.06, 30.01, 2)], 3.6);
    assert.deepEqual(out.map((p) => [p.kind, p.top, p.courses.map((c) => c.slug).sort().join("")]).sort(), [["group", null, "ab"], ["group", 2, "cd"]]);
    assert.ok(Math.hypot(out[0].x - out[1].x, out[0].y - out[1].y) > 20, "and they don't cover each other");
  });

  test("at the closest zoom every place has its own pin that can be clicked", () => {
    for (const phone of [false, true]) {
      const out: P[] = lay(close, MAX_ZOOM, phone);
      assert.equal(out.length, 6);
      for (const p of out) for (const o of out) if (p !== o) assert.ok(Math.hypot(p.x - o.x, p.y - o.y) >= (phone ? 25.5 : 14.5), `${p.key} ${o.key}`);
    }
  });

  test("the chosen course leaves its group and stays exactly in place", () => {
    const out: P[] = lay(close, 3.6, false, "a");
    const { x, y } = pins.toWorld(-71.15, 42.31), a = out.find((p) => p.key === "a")!;
    assert.deepEqual([a.kind, a.size, a.courses.length], ["played", 15, 1]);
    assert.ok(Math.abs(a.x - x * pins.worldSize(3.6)) < 1e-6 && Math.abs(a.y - y * pins.worldSize(3.6)) < 1e-6);
  });
});
