/**
 * Golf courses: reads data/golf and reports what an import would use.
 * Report only. It has no database code yet, so it cannot change anything.
 *
 *   npm run golf:report
 *
 * Reads   courses.csv, my-map.kml, corrections.json (my decisions, keyed by the
 *         course name exactly as the CSV has it)
 * Writes  osm-cache.json (OpenStreetMap answers, so nothing is asked twice)
 */
import { existsSync } from "node:fs";
import { editDistance, miles, readCorrections, readNote, readPins, readSheet, sameKey, splitName, squash, type Pin, type SheetRow } from "./lib/golf-files.ts";
import { matchCourse, osmRef, placeCity, STATES, type Match } from "./lib/golf-match.ts";
import { Nominatim } from "./lib/nominatim.ts";

const DIR = "data/golf";
for (const f of ["courses.csv", "my-map.kml"]) {
  if (!existsSync(`${DIR}/${f}`)) { console.error(`Missing ${DIR}/${f}`); process.exit(1); }
}
const YEARS: Record<number, number> = { 2012: 2, 2013: 3, 2014: 3, 2015: 8, 2016: 14, 2017: 9, 2018: 13, 2019: 22, 2020: 20, 2021: 29, 2022: 29, 2023: 19, 2024: 17, 2025: 11, 2026: 10 };
const REGIONS: Record<string, number> = { TX: 117, MA: 19 };
const US_OPEN: Record<string, number[]> = { "Erin Hills Golf Course": [2017], "The Country Club": [1913, 1963, 1988, 2022] };

const sheet = readSheet(`${DIR}/courses.csv`);
const pins = readPins(`${DIR}/my-map.kml`);
const fixes = readCorrections(`${DIR}/corrections.json`);
const unknown = Object.keys(fixes).filter((k) => !sheet.some((r) => r.name === k));
if (unknown.length) throw new Error(`corrections.json names courses the sheet doesn't have: ${unknown.join(", ")}`);

const title = (s: string) => console.log(`\n## ${s}\n`);
const line = (...parts: (string | number)[]) => console.log("- " + parts.join(" | "));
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
for (const r of sheet) if (tidy(r.name) !== squash(r.name)) line(`name: ${squash(r.name)}`, `→ ${tidy(r.name)}`);
for (const r of sheet) {
  const m = matches.get(r)!, city = m.place && placeCity(m.place);
  if (!m.cityCenter) line(`city: ${squash(r.city)} ${r.region} (${squash(r.name)})`, `not a known place${city ? `, OSM says ${city}` : ""}`);
}
console.log("\nCity differs from OpenStreetMap's address (often fine: mailing address or neighborhood):");
for (const r of sheet) {
  const m = matches.get(r)!, city = m.place && placeCity(m.place);
  if (city && m.cityCenter && !/town|village|municipal/i.test(city) && sameKey(city) !== sameKey(r.city)) line(squash(r.name), `sheet ${squash(r.city)}`, `OSM ${city}`, `${mi(m.fromCity)} from ${squash(r.city)}`);
}

console.log("\nPossible duplicates:");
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
const notes = sheet.map((r) => ({ r, n: readNote(r.note) }));
const list = (label: string, items: string[]) => { console.log(`${label}: ${items.length}`); for (const i of items) line(i); console.log(); };
const ranks = (l: string) => notes.flatMap(({ r, n }) => n.ranks.filter((x) => x.list === l).map((x) => ({ r, rank: x.rank }))).sort((a, b) => a.rank - b.rank).map((x) => `#${x.rank} ${squash(x.r.name)}`);
list("Top 100 Public", ranks("public"));
list("Top 100 overall", ranks("overall"));
list("US Open", notes.filter((x) => x.n.usOpenYears.length).map(({ r, n }) => {
  const real = US_OPEN[squash(r.name)];
  return `${squash(r.name)}: notes say ${n.usOpenYears.join(", ")}${real && String(real) !== String(n.usOpenYears) ? ` → suggest ${real.join(", ")}` : ""}`;
}));
list("PGA Tour site", notes.filter((x) => x.n.pgaTourSite).map(({ r, n }) => `${squash(r.name)}: ${n.other.join("; ")}`));
list("College home course", notes.filter((x) => x.n.collegeHome).map(({ r, n }) => `${squash(r.name)}: ${n.collegeHome}`));
list("Closed", notes.filter((x) => x.n.closed).map(({ r }) => squash(r.name)));
list("No badge fits, kept as the private note", notes.filter((x) => x.n.other.length && !x.n.pgaTourSite).map(({ r, n }) => `${squash(r.name)}: ${n.other.join("; ")}`));

// ---- Positions
title("OpenStreetMap matches");
const LEVELS = { sure: "Sure", club: "Right club, but this layout isn't labeled separately (uses the club's position)", check: "Please check", none: "No match" };
for (const [level, label] of Object.entries(LEVELS)) {
  const rows = pairs.filter((p) => matches.get(p.row)!.level === level);
  console.log(`${label}: ${rows.length}`);
  for (const { row, pin } of rows) {
    const m = matches.get(row)!;
    const from = pin?.lat != null ? `${mi(m.fromPin)} from your pin` : m.fromCity !== null ? `${mi(m.fromCity)} from ${squash(row.city)} center` : "no reference point";
    if (m.place) line(squash(row.name), m.place.name, osmRef(m.place), from, ...(m.why ? [m.why] : []));
    else line(squash(row.name), `${squash(row.city)} ${row.region}`, m.why, pin?.lat != null ? "your pin has coordinates, so that is used" : "NO POSITION");
  }
  console.log();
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
console.log(`\n${wrong ? `${wrong} counts differ` : "All counts match"}. OpenStreetMap requests this run: ${osm.asked}.`);
