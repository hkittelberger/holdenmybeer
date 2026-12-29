/**
 * Golf courses: reads data/golf, then reports on it or imports it.
 *
 *   npm run golf:report                          no database, only prints
 *   npm run golf:import -- ep-some-branch-a1b2   writes to that Neon branch
 *
 * The import needs migration 018. The branch is always named by its endpoint
 * ID, and the connection string is the one in .env with that host, so it can't
 * write to a database by accident. Running it again is safe: see golf-write.ts.
 *
 * Reads   courses.csv, my-map.kml, corrections.json (my decisions, keyed by the
 *         course name exactly as the CSV has it)
 *         architects.csv (who designed what; rows with something in "To do" wait)
 *         positions.csv (coordinates pasted from Google Maps; these win)
 * Writes  osm-cache.json (OpenStreetMap answers, so nothing is asked twice)
 *         check-map.kml (every position, to import into Google My Maps and look at)
 */
import { existsSync, writeFileSync } from "node:fs";
import { Client } from "pg";
import { editDistance, miles, readArchitects, readCorrections, readNote, readPins, readPositions, readSheet, sameKey, splitName, squash, type Pin, type Position, type SheetRow } from "./lib/golf-files.ts";
import { matchCourse, osmRef, placeCity, STATES, type Match } from "./lib/golf-match.ts";
import { importArchitects, importCourses, type CourseRow } from "./lib/golf-write.ts";
import { Nominatim } from "./lib/nominatim.ts";
import { pgConnectionString } from "../src/lib/pg-conn.ts";

const DIR = "data/golf";
const args = process.argv.slice(2);
const importing = args[0] === "import";
const branch = args[1] ?? "";
let url = "";
if (importing) {
  url = Object.values(process.env).find((v) => v && /^postgres(ql)?:/.test(v) && branch.startsWith("ep-") && new URL(v).hostname.split(".")[0].replace(/-pooler$/, "") === branch) ?? "";
  if (!url) { console.error(`Name the Neon branch to write to (ep-...). .env has no connection string for "${branch}".`); process.exit(1); }
}
/** The report. Silent while importing. */
const say = (text = "") => { if (!importing) console.log(text); };
for (const f of ["courses.csv", "my-map.kml"]) {
  if (!existsSync(`${DIR}/${f}`)) { console.error(`Missing ${DIR}/${f}`); process.exit(1); }
}
const YEARS: Record<number, number> = { 2012: 2, 2013: 3, 2014: 3, 2015: 8, 2016: 14, 2017: 9, 2018: 13, 2019: 22, 2020: 20, 2021: 29, 2022: 29, 2023: 19, 2024: 17, 2025: 11, 2026: 10 };
const REGIONS: Record<string, number> = { TX: 117, MA: 19 };

const sheet = readSheet(`${DIR}/courses.csv`);
const pins = readPins(`${DIR}/my-map.kml`);
const fixes = readCorrections(`${DIR}/corrections.json`);
const pasted = readPositions(`${DIR}/positions.csv`);
const credits = readArchitects(`${DIR}/architects.csv`);
const known = new Set(sheet.map((r) => r.name));
const unknown = [...Object.keys(fixes), ...Object.values(fixes).flatMap((f) => f.samePinAs ?? []), ...pasted.keys(), ...credits.keys()].filter((k) => !known.has(k));
if (unknown.length) throw new Error(`corrections.json, positions.csv or architects.csv names courses the sheet doesn't have: ${unknown.join(", ")}`);

const title = (s: string) => say(`\n## ${s}\n`);
const line = (...parts: (string | number)[]) => say("- " + parts.join(" | "));
const mi = (n: number | null) => (n === null ? "?" : `${n.toFixed(1)} mi`);

// ---- Rows and pins
title("Rows and pins");
const pairs: { row: SheetRow; pin: Pin | null; how: string }[] = [];
const left = new Set(pins);
for (const row of sheet) {
  const pin = [...left].find((p) => sameKey(p.name) === sameKey(row.name));
  if (pin) left.delete(pin);
  pairs.push({ row, pin: pin ?? null, how: "same name" });
}
for (const pair of pairs.filter((p) => !p.pin)) {
  const close = [...left].map((p) => ({ p, d: editDistance(sameKey(p.name), sameKey(pair.row.name)) })).sort((a, b) => a.d - b.d)[0];
  if (close && close.d <= 3) { pair.pin = close.p; pair.how = `spelled differently: "${close.p.name}"`; left.delete(close.p); }
}
const located = pins.filter((p) => p.lat !== null).length;
line(`CSV rows ${sheet.length}`, `map pins ${pins.length}`, `pins with coordinates ${located}`, `pins with only an address ${pins.length - located}`, `pins with a photo ${pins.filter((p) => p.hasPhoto).length}`);
line(`paired by the same name ${pairs.filter((p) => p.how === "same name" && p.pin).length}`, `rows without a pin ${pairs.filter((p) => !p.pin).length}`, `pins without a row ${left.size}`);
for (const p of pairs.filter((x) => x.pin && x.how !== "same name")) line(p.row.name, p.how);
for (const { row, pin } of pairs) {
  if (!pin) { line(row.name, "NO PIN"); continue; }
  const diff = [
    squash(pin.city) !== squash(row.city) && `city: sheet "${squash(row.city)}", map "${squash(pin.city)}"`,
    pin.region !== row.region && `state: sheet ${row.region}, map ${pin.region}`,
    pin.year !== row.year && `year: sheet ${row.year}, map ${pin.year}`,
  ].filter(Boolean);
  if (diff.length) line(row.name, diff.join(", "));
}

// ---- OpenStreetMap
const osm = new Nominatim(`${DIR}/osm-cache.json`);
const matches = new Map<SheetRow, Match>();
for (const { row, pin } of pairs) {
  const fix = fixes[row.name] ?? {};
  matches.set(row, await matchCourse(osm, {
    name: fix.name ?? row.name, city: fix.city ?? squash(row.city), region: fix.region ?? row.region,
    pin: pin && pin.lat !== null && pin.lng !== null ? { lat: pin.lat, lng: pin.lng } : null,
    osm: fix.osm, osmSearch: fix.osmSearch,
  }));
}

// ---- Cleanups
title("Suggested cleanups");
const spaced = sheet.filter((r) => [r.name, r.city, r.region, r.note].some((v) => v !== squash(v)));
line(`stray spaces in ${spaced.length} rows, all trimmed on import`);
const tidy = (s: string) => squash(s).replace(/\bGlub\b/g, "Club").replace(/\bCouse\b/g, "Course").replace(/\bGolf Golf\b/g, "Golf").replace(/\bclub\b/g, "Club").replace(/\bGC\b/g, "Golf Club");
for (const r of sheet) if (fixes[r.name]?.name || fixes[r.name]?.city) line("corrected", squash(r.name), `${fixes[r.name].name ?? squash(r.name)}, ${fixes[r.name].city ?? squash(r.city)}`);
for (const r of sheet) if (!fixes[r.name]?.name && tidy(r.name) !== squash(r.name)) line(`name: ${squash(r.name)}`, `→ ${tidy(r.name)}`);
for (const r of sheet) {
  const m = matches.get(r)!, city = m.place && placeCity(m.place);
  if (!m.cityCenter) line(`city: ${squash(r.city)} ${r.region} (${squash(r.name)})`, `not a known place${city ? `, OSM says ${city}` : ""}`);
}
say("\nCity differs from OpenStreetMap's address (often fine: mailing address or neighborhood):");
for (const r of sheet) {
  const m = matches.get(r)!, city = m.place && placeCity(m.place);
  if (city && m.cityCenter && !/town|village|municipal/i.test(city) && sameKey(city) !== sameKey(fixes[r.name]?.city ?? r.city)) line(squash(r.name), `sheet ${squash(r.city)}`, `OSM ${city}`, `${mi(m.fromCity)} from ${squash(r.city)}`);
}

say("\nPossible duplicates:");
let dup = 0;
for (const [i, a] of sheet.entries()) for (const b of sheet.slice(i + 1)) {
  if (a.region !== b.region) continue;
  const A = splitName(a.name), B = splitName(b.name), pa = matches.get(a)!.place, pb = matches.get(b)!.place;
  if (sameKey(A.club) === sameKey(B.club) && A.layout && B.layout && sameKey(A.layout) !== sameKey(B.layout)) continue;
  const close = editDistance(sameKey(A.club), sameKey(B.club)) <= 3;
  const samePlace = pa && pb && miles(+pa.lat, +pa.lon, +pb.lat, +pb.lon) < 0.3;
  if (close || samePlace) { dup++; line(squash(a.name), squash(b.name), close ? "similar names" : "same place on OpenStreetMap"); }
}
if (!dup) line("none");

// ---- Notes
title("Read from the notes");
const notes = sheet.map((r) => {
  const n = readNote(r.note), f = fixes[r.name] ?? {};
  return { r, n: { ...n, usOpenYears: f.usOpenYears ?? n.usOpenYears, pgaTourSite: f.pgaTourSite ?? n.pgaTourSite, collegeHome: f.collegeHome === undefined ? n.collegeHome : f.collegeHome, closed: f.closed ?? n.closed } };
});
const list = (label: string, items: string[]) => { say(`${label}: ${items.length}`); for (const i of items) line(i); say(); };
const ranks = (l: string) => notes.flatMap(({ r, n }) => n.ranks.filter((x) => x.list === l).map((x) => ({ r, rank: x.rank }))).sort((a, b) => a.rank - b.rank).map((x) => `#${x.rank} ${squash(x.r.name)}`);
list("Top 100 Public", ranks("public"));
list("Top 100 overall", ranks("overall"));
list("US Open", notes.filter((x) => x.n.usOpenYears.length).map(({ r, n }) => `${squash(r.name)}: ${n.usOpenYears.join(", ")}`));
list("PGA Tour site", notes.filter((x) => x.n.pgaTourSite).map(({ r, n }) => `${squash(r.name)}: ${n.other.join("; ") || "added in corrections"}`));
list("College home course", notes.filter((x) => x.n.collegeHome).map(({ r, n }) => `${squash(r.name)}: ${n.collegeHome}`));
list("Renamed (old name on hover)", sheet.flatMap((r) => (fixes[r.name]?.formerNames ? [`${fixes[r.name].name ?? squash(r.name)}: formerly ${fixes[r.name].formerNames!.join(", ")}`] : [])));
list("Closed", notes.filter((x) => x.n.closed).map(({ r }) => squash(r.name)));
list("No badge fits, kept as the private note", notes.filter((x) => x.n.other.length && !x.n.pgaTourSite).map(({ r, n }) => `${squash(r.name)}: ${n.other.join("; ")}`));

// ---- Architects
title("Architects");
line(`credited ${credits.size}`, `waiting in architects.csv ${sheet.length - credits.size}`, `designers ${new Set([...credits.values()].flat()).size}`);

// ---- Positions
/** Pasted coordinates win, then a shared clubhouse, then OpenStreetMap unless my own pin falls outside its outline. */
function position(row: SheetRow): Position | null {
  const fix = fixes[row.name] ?? {}, paste = pasted.get(row.name);
  if (paste) return { ...paste, source: "manual", note: "pasted from Google Maps" };
  if (fix.lat !== undefined && fix.lng !== undefined) return { lat: fix.lat, lng: fix.lng, source: "manual", note: "set in corrections" };
  if (fix.samePinAs) {
    const other = position(sheet.find((r) => r.name === fix.samePinAs)!);
    return other && { ...other, note: `same clubhouse as ${fix.samePinAs}` };
  }
  const pin = pairs.find((p) => p.row === row)!.pin, place = matches.get(row)!.place;
  const own = pin?.lat != null && pin.lng != null ? { lat: pin.lat, lng: pin.lng } : null;
  if (place) {
    const [south, north, west, east] = place.boundingbox.map(Number);
    if (own && !(own.lat >= south && own.lat <= north && own.lng >= west && own.lng <= east)) {
      return { ...own, source: "my_maps", note: "your pin, which is outside OpenStreetMap's outline" };
    }
    return { lat: Number(place.lat), lng: Number(place.lon), source: "osm", note: place.name, place };
  }
  return own && { ...own, source: "my_maps", note: "your pin" };
}
const positions = new Map(sheet.map((r) => [r, position(r)]));
title("Where each pin comes from");
for (const [source, label] of [["osm", "OpenStreetMap"], ["my_maps", "My Maps pins"], ["manual", "Pasted from Google Maps"]]) line(`${label}: ${[...positions.values()].filter((p) => p?.source === source).length}`);
for (const [r, p] of positions) if (p && (p.source !== "osm" || p.note.startsWith("same clubhouse"))) line(squash(r.name), p.note);
const missing = sheet.filter((r) => !positions.get(r));
say(`\nStill no position: ${missing.length}`);
for (const r of missing) line(squash(r.name), `${squash(r.city)} ${r.region}`);
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
writeFileSync(`${DIR}/check-map.kml`, `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Position check</name>\n${[...positions].flatMap(([r, p]) => (p ? [`<Placemark><name>${esc(fixes[r.name]?.name ?? squash(r.name))}</name><description>${esc(`${p.source}: ${p.note}`)}</description><Point><coordinates>${p.lng},${p.lat},0</coordinates></Point></Placemark>`] : [])).join("\n")}\n</Document></kml>\n`);

title("OpenStreetMap matches");
const LEVELS = { sure: "Sure", club: "Right club, but this layout isn't labeled separately (uses the club's position)", check: "Please check", none: "No match" };
for (const [level, label] of Object.entries(LEVELS)) {
  const rows = pairs.filter((p) => matches.get(p.row)!.level === level);
  say(`${label}: ${rows.length}`);
  for (const { row, pin } of rows) {
    const m = matches.get(row)!;
    const from = pin?.lat != null ? `${mi(m.fromPin)} from your pin` : m.fromCity !== null ? `${mi(m.fromCity)} from ${squash(row.city)} center` : "no reference point";
    if (m.place) line(squash(row.name), m.place.name, osmRef(m.place), from, ...(m.why ? [m.why] : []));
    else line(squash(row.name), `${squash(row.city)} ${row.region}`, m.why, pin?.lat != null ? "your pin has coordinates, so that is used" : "NO POSITION");
  }
  say();
}

// ---- Counts
title("Counts");
const count = <K extends string | number>(keys: K[]) => keys.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<K, number>());
const byYear = count(sheet.map((r) => fixes[r.name]?.year ?? r.year));
const byRegion = count(sheet.map((r) => fixes[r.name]?.region ?? squash(r.region)));
let wrong = 0;
const check = (label: string, got: number, want: number) => { if (got !== want) wrong++; line(`${label}: ${got}`, got === want ? "ok" : `EXPECTED ${want}`); };
check("Courses", sheet.length, 209);
for (const y of new Set([...Object.keys(YEARS).map(Number), ...byYear.keys()])) check(String(y), byYear.get(y) ?? 0, YEARS[y] ?? 0);
for (const [r, n] of Object.entries(REGIONS)) check(r, byRegion.get(r) ?? 0, n);
check("US states", [...byRegion.keys()].filter((r) => STATES[r]).length, 26);
check("Other countries", [...byRegion.keys()].filter((r) => !STATES[r]).length, 1);
line("All: " + [...byRegion].sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r} ${n}`).join(", "));
say(`\n${wrong ? `${wrong} counts differ` : "All counts match"}. OpenStreetMap requests this run: ${osm.asked}.`);

if (importing) {
  const problems = [...(wrong ? [`${wrong} counts differ from the expected ones`] : []), ...(missing.length ? [`${missing.length} courses have no position`] : [])];
  if (problems.length) { console.error(`Not importing: ${problems.join("; ")}. Run npm run golf:report.`); process.exit(1); }
  const rows = new Map(notes.map(({ r, n }): [string, CourseRow] => {
    const fix = fixes[r.name] ?? {}, p = positions.get(r)!, region = fix.region ?? squash(r.region);
    const [south, north, west, east] = p.place?.boundingbox.map(Number) ?? [];
    return [r.name, {
      name: fix.name ?? squash(r.name), former_names: fix.formerNames ?? [],
      city: fix.city ?? squash(r.city), region, country: fix.country ?? (STATES[region] ? "US" : region),
      lat: p.lat, lng: p.lng, location_source: p.source,
      osm_type: p.place?.osm_type ?? null, osm_id: p.place?.osm_id ?? null, bbox: p.place ? [west, south, east, north] : null,
      played_year: fix.year ?? r.year, played_month: fix.month ?? null, played_day: fix.day ?? null,
      closed: n.closed, us_open_years: n.usOpenYears, pga_tour_site: n.pgaTourSite, college_home: n.collegeHome,
      private_note: n.other.join("; ") || null,
    }];
  }));
  const db = new Client({ connectionString: pgConnectionString(url) });
  await db.connect();
  try {
    const done = await importCourses(db, rows);
    console.log(`${branch}: ${done.added} added, ${done.updated.length} updated, ${done.unchanged} unchanged`);
    for (const u of done.updated) console.log(`- updated ${u}`);
    for (const k of done.kept) console.log(`- kept your edit in admin: ${k}`);
    const by = await importArchitects(db, credits);
    console.log(`architects: ${by.added} courses credited, ${by.updated.length} changed, ${by.unchanged} unchanged`);
    for (const u of by.updated) console.log(`- changed ${u}`);
    for (const k of by.kept) console.log(`- kept your edit in admin: ${k}`);
    for (const d of done.deleted) console.log(`- deleted in admin, left out: ${d}`);
  } finally {
    await db.end();
  }
}
