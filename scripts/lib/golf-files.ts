/** Reads the private files in data/golf (git-ignored). No database, no network. */
import { existsSync, readFileSync } from "node:fs";
import type { Place } from "./nominatim.ts";

export type Pin = { name: string; address: string; city: string; region: string; year: number | null; lat: number | null; lng: number | null; hasPhoto: boolean };
export type SheetRow = { row: number; name: string; city: string; region: string; year: number; note: string };
/** One entry per course to correct, keyed by the name exactly as the sheet has it. */
export type Correction = Partial<{
  /** The name shown. After a rename, the old ones go in formerNames ("Formerly …" on hover). */
  name: string; formerNames: string[]; city: string; region: string; country: string; year: number; month: number; day: number;
  closed: boolean; usOpenYears: number[]; pgaTourSite: boolean; collegeHome: string | null;
  /** "way/123" picks that OpenStreetMap match; null refuses every match. */
  osm: string | null;
  /** Name to search for when OpenStreetMap uses a different one. */
  osmSearch: string;
  /** Shares a clubhouse with this course (named as in the CSV), so it gets the same pin. */
  samePinAs: string;
  lat: number; lng: number;
}>;

/** Quoted fields, doubled quotes and CRLF, which is everything Excel writes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (src[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n") { row.push(field.replace(/\r$/, "")); rows.push(row); row = []; field = ""; }
    else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/** Values are left untrimmed so the report can point out stray spaces. */
export function readSheet(path: string): SheetRow[] {
  const rows = parseCsv(readFileSync(path, "utf8"));
  const head = rows.findIndex((r) => r[0]?.trim().toLowerCase() === "course");
  if (head < 0) throw new Error(`${path}: no header row starting with "Course"`);
  return rows.slice(head + 1).flatMap((r, i) => {
    if (!r[0]?.trim()) return [];
    const year = Number(r[3]);
    if (!Number.isInteger(year)) throw new Error(`${path}: "${r[0]}" has no valid year (${r[3]})`);
    return [{ row: head + 2 + i, name: r[0], city: r[1] ?? "", region: r[2] ?? "", year, note: r[4] ?? "" }];
  });
}

const decode = (s: string) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, "&");
const tag = (xml: string, name: string) => {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]) : "";
};

export function readPins(path: string): Pin[] {
  const kml = readFileSync(path, "utf8");
  return [...kml.matchAll(/<Placemark>([\s\S]*?)<\/Placemark>/g)].map(([, p]) => {
    const data = new Map(
      [...p.matchAll(/<Data name="([^"]*)">\s*<value>([\s\S]*?)<\/value>/g)].map((m) => [m[1].replace(/^\uFEFF/, ""), decode(m[2])]),
    );
    const [lng, lat] = tag(p, "coordinates").trim().split(",").map(Number);
    const has = Number.isFinite(lat) && Number.isFinite(lng);
    const year = Number(data.get("Year"));
    return {
      name: tag(p, "name"), address: tag(p, "address"), city: data.get("City") ?? "", region: data.get("State") ?? "",
      year: Number.isFinite(year) && year ? year : null,
      lat: has ? lat : null, lng: has ? lng : null, hasPhoto: data.has("gx_media_links"),
    };
  });
}

export function readCorrections(path: string): Record<string, Correction> {
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
}

export const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const plain = (s: string) => squash(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Name split at the brackets: "Bentwater (Miller)" is club "Bentwater", layout "Miller". */
export function splitName(name: string): { club: string; layout: string } {
  const m = squash(name).match(/^(.*?)\s*\(([^)]*)\)$/);
  return m ? { club: m[1], layout: m[2] } : { club: squash(name), layout: "" };
}

const GENERIC = new Set("the a at of on and golf club course courses country yacht glub couse cub links resort cc gc municipal muni park".split(" "));
/** The words that tell one course from another. */
export function coreWords(name: string): string[] {
  const words = plain(name).split(" ").filter(Boolean);
  const core = words.filter((w) => !GENERIC.has(w));
  return core.length ? core : words;
}

export function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
export const sameKey = plain;

export function miles(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * rad) / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLng - aLng) * rad) / 2) ** 2;
  return 7917.5 * Math.asin(Math.sqrt(h));
}

export type NoteFacts = { usOpenYears: number[]; pgaTourSite: boolean; collegeHome: string | null; closed: boolean; ranks: { list: "public" | "overall"; rank: number }[]; other: string[] };
export function readNote(note: string): NoteFacts {
  const out: NoteFacts = { usOpenYears: [], pgaTourSite: false, collegeHome: null, closed: false, ranks: [], other: [] };
  for (const part of note.split(/\s\/\s/).map(squash).filter(Boolean)) {
    let m;
    if ((m = part.match(/^(\d{4}) U\.?S\.? Open Site$/i))) out.usOpenYears.push(Number(m[1]));
    else if ((m = part.match(/^Top 100 (Public )?Course \(#(\d+)\)$/i))) out.ranks.push({ list: m[1] ? "public" : "overall", rank: Number(m[2]) });
    else if ((m = part.match(/^(.*) Home Course$/i))) out.collegeHome = m[1];
    else if (/\(PGA Tour\)/i.test(part)) { out.pgaTourSite = true; out.other.push(part); }
    else if (/\b(closed|no longer open|defunct)\b/i.test(part)) out.closed = true;
    else out.other.push(part);
  }
  return out;
}

/** positions.csv: coordinates pasted from Google Maps ("30.123, -95.456"), by course name. */
export function readPositions(path: string): Map<string, { lat: number; lng: number }> {
  const out = new Map<string, { lat: number; lng: number }>();
  if (!existsSync(path)) return out;
  const [head, ...rows] = parseCsv(readFileSync(path, "utf8"));
  const name = head.indexOf("Course"), at = head.indexOf("Coordinates");
  if (name < 0 || at < 0) throw new Error(`${path}: needs "Course" and "Coordinates" columns`);
  for (const r of rows) {
    let value = squash(r[at] ?? "");
    if (!value) continue;
    // Pasted in a text editor, the comma has no quotes and splits the pair over two cells.
    if (/^-?\d+\.\d+$/.test(value) && /^\s*-?\d+\.\d+\s*$/.test(r[at + 1] ?? "")) value += `, ${squash(r[at + 1])}`;
    const m = value.match(/^\(?(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)\)?$/);
    if (!m) throw new Error(`${path}: can't read the coordinates for "${r[name]}": ${value}`);
    out.set(r[name], { lat: Number(m[1]), lng: Number(m[2]) });
  }
  return out;
}

export type Position = { lat: number; lng: number; source: "osm" | "my_maps" | "manual"; note: string; place?: Place };

/**
 * architects.csv: who designed each course, by the name exactly as the sheet has it.
 * A row is left out while it has no architects or something in "To do".
 */
export function readArchitects(path: string): Map<string, string[]> {
  if (!existsSync(path)) return new Map();
  const [head, ...rows] = parseCsv(readFileSync(path, "utf8"));
  const [course, architects, todo] = ["Course", "Architects", "To do"].map((c) => head.indexOf(c));
  if (course < 0 || architects < 0 || todo < 0) throw new Error(`${path} needs the columns Course, Architects and To do`);
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const names = [...new Set((r[architects] ?? "").split(";").map(squash).filter(Boolean))];
    if (names.length && !squash(r[todo] ?? "")) out.set(r[course], names);
  }
  return out;
}
