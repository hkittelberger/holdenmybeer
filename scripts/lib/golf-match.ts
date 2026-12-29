/** Pairs each course with its OpenStreetMap golf course and says how sure it is. */
import { coreWords, editDistance, miles, splitName } from "./golf-files.ts";
import { isGolfCourse, type Nominatim, type Place } from "./nominatim.ts";

export const STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts",
  MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico",
  NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina",
  SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

export type Target = { name: string; city: string; region: string; pin: { lat: number; lng: number } | null; osm?: string | null; osmSearch?: string };
export type Match = {
  place: Place | null;
  /** sure: name and place agree. club: right club, but OSM has no outline for this layout. check: a person should look. */
  level: "sure" | "club" | "check" | "none";
  why: string;
  cityCenter: { lat: number; lng: number } | null;
  fromPin: number | null;
  fromCity: number | null;
  others: Place[];
};

export const osmRef = (p: Place) => `${p.osm_type}/${p.osm_id}`;
export const placeCity = (p: Place) => p.address?.city ?? p.address?.town ?? p.address?.village ?? p.address?.municipality ?? p.address?.hamlet ?? null;
const near = (a: string, b: string) => a === b || (a.length > 4 && editDistance(a, b) <= 1);
const covers = (all: string[], some: string[]) => some.every((w) => all.some((x) => near(x, w)));
const box = (c: { lat: number; lng: number }, d: number) => [c.lng - d, c.lat + d, c.lng + d, c.lat - d].map((n) => n.toFixed(3)).join(",");

export async function matchCourse(osm: Nominatim, t: Target): Promise<Match> {
  const country = STATES[t.region] ? "us" : t.region.toLowerCase();
  const state = STATES[t.region];
  const { club, layout } = splitName(t.name);
  // osmSearch: the name OpenStreetMap uses, when it is a different one.
  const core = coreWords(t.osmSearch ?? club);
  const layoutWords = layout && !t.osmSearch ? coreWords(layout) : [];

  const [c] = await osm.search({ city: t.city, ...(state ? { state } : {}), countrycodes: country, limit: "1" });
  const cityCenter = c ? { lat: Number(c.lat), lng: Number(c.lon) } : null;
  const anchor = t.pin ?? cityCenter;

  const found = new Map<string, Place>();
  const named = (p: Place) => {
    const w = coreWords(p.name || "?");
    return covers(w, core) || covers(core, w);
  };
  const ask = async (params: Record<string, string>) => {
    for (const p of await osm.search({ limit: "40", countrycodes: country, ...params })) {
      if (isGolfCourse(p) && (!state || !p.address?.state || p.address.state === state)) found.set(osmRef(p), p);
    }
    return [...found.values()].some(named);
  };
  const local = anchor ? { viewbox: box(anchor, t.pin ? 0.15 : 0.3), bounded: "1" } : null;
  const short = core.join(" ");
  // "golf course" at the end makes Nominatim look for golf courses only.
  void ((local && (await ask({ q: `${short} golf course`, ...local }))) ||
    (local && (await ask({ q: t.osmSearch ?? club, ...local }))) ||
    (local && (await ask({ q: short, ...local }))) ||
    (await ask({ q: `${short} golf course, ${state ?? t.city}` })) ||
    (await ask({ q: `${t.osmSearch ?? club}, ${t.city}` })));

  const at = (p: Place) => ({ lat: Number(p.lat), lng: Number(p.lon) });
  /** Past this, a shared word in the name is a coincidence. */
  const tooFar = (p: Place) => (dist(p, anchor) ?? 0) > (t.pin ? 3 : 80);
  const dist = (p: Place, from: { lat: number; lng: number } | null) => (from ? miles(from.lat, from.lng, at(p).lat, at(p).lng) : null);
  const rank = (p: Place) => {
    const w = coreWords(p.name || "?");
    const extra = w.filter((x) => !core.some((k) => near(k, x)));
    let s = 0;
    if (covers(w, core)) s += 4;
    else if (covers(core, w)) s += 3;
    if (layoutWords.length) s += covers(w, layoutWords) ? 3 : extra.length === 0 ? 1 : 0;
    else s -= Math.min(extra.length, 3) * 0.5;
    if (!extra.length) s += 1;
    return s - Math.min(dist(p, anchor) ?? 0, 100) / 20;
  };
  const all = [...found.values()].sort((a, b) => rank(b) - rank(a));
  const pinned = t.osm ? all.find((p) => osmRef(p) === t.osm) : null;
  if (t.osm && !pinned) throw new Error(`corrections.json picks ${t.osm} for "${t.name}", but the search does not return it`);
  const place = t.osm === null ? null : (pinned ?? all.find((p) => named(p) && !tooFar(p)) ?? null);
  const base = { place, cityCenter, fromPin: null, fromCity: null, others: all.filter((p) => p !== place) };
  if (!place) return { ...base, level: "none", why: t.osm === null ? "refused in corrections" : all.length ? "only other courses nearby" : "nothing found" };

  const fromPin = dist(place, t.pin), fromCity = dist(place, cityCenter);
  const words = coreWords(place.name);
  const reasons: string[] = [];
  if (t.osmSearch) reasons.push(`listed under another name`);
  else if (!covers(words, core)) reasons.push("OSM name is shorter");
  if (fromPin !== null && fromPin > 1.5) reasons.push(`${fromPin.toFixed(1)} mi from your pin`);
  if (fromPin === null && fromCity !== null && fromCity > 25) reasons.push(`${fromCity.toFixed(0)} mi from ${t.city}`);
  if (!cityCenter && !t.pin) reasons.push(`"${t.city}" is not a known place`);
  const rivals = all.filter((p) => p !== place && named(p) && rank(place) - rank(p) < 0.5 && (dist(p, at(place)) ?? 0) > 1.5);
  if (rivals.length) reasons.push(`${rivals.length} other close match${rivals.length > 1 ? "es" : ""}`);
  const layoutOk = !layoutWords.length || (covers(words, layoutWords) && !covers(core, layoutWords));
  const level = pinned ? "sure" : reasons.length ? "check" : layoutOk ? "sure" : "club";
  if (!layoutOk) reasons.push(`no "${layout}" in the OSM name`);
  return { ...base, fromPin, fromCity, level, why: pinned ? "picked in corrections" : reasons.join("; ") };
}
