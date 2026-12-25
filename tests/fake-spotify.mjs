// Preloaded into the hourly script by tracklists.test.ts. No network.
import { appendFileSync } from "node:fs";
const mode = process.env.FAKE_MODE ?? "";
const artist = (id) => ({ id, uri: `spotify:artist:${id}`, name: id });
const SIZE = { big: 120, bad: 2 };
const size = (id) => SIZE[id] ?? 3;
const track = (al, i) => ({
  id: `${al}${i}`, uri: `spotify:track:${al}${i}`, name: `${al} ${i}`, duration_ms: 1000,
  track_number: i, disc_number: 1, artists: [artist(i === 2 ? "Guest" : "A")],
});
const all = (al) => Array.from({ length: size(al) }, (_, i) => track(al, i + 1));
const album = (id) => id === "gone" ? null : {
  id, uri: `spotify:album:${id}`, name: id, album_type: "album", total_tracks: size(id),
  images: [], artists: [artist("A")], release_date_precision: "day",
  release_date: id === "bad" ? "not-a-date" : "2020-01-01",
  tracks: { items: all(id).slice(0, 50), next: size(id) > 50 ? "x" : null },
};
const json = (b, status = 200, headers = {}) => new Response(JSON.stringify(b), { status, headers });
let calls = 0;
globalThis.fetch = async (input) => {
  const u = new URL(String(input));
  if (u.pathname.endsWith("/api/token")) return json({ access_token: "t", expires_in: 3600 });
  const path = u.pathname.replace("/v1", "") + u.search;
  appendFileSync("calls.log", path + "\n");
  calls++;
  if (mode === "quota2" && calls > 1) return json({}, 429, { "Retry-After": "80000" });
  if (mode === "down" && path.startsWith("/albums")) return json({}, 400);
  if (path.startsWith("/tracks/"))
    return json({ ...track("x", 1), name: "", duration_ms: 0, artists: [{ ...artist("VA"), name: "" }],
      album: { ...album("spam"), name: "", release_date: "0000", release_date_precision: "year" } });
  if (path.startsWith("/artists/")) return json({ ...artist(path.split("/")[2]), images: [{ url: "pic" }] });
  const page = path.match(/^\/albums\/(\w+)\/tracks\?limit=50&offset=(\d+)/);
  if (page) return json({ items: all(page[1]).slice(+page[2], +page[2] + 50), next: +page[2] + 50 < size(page[1]) ? "x" : null });
  const ids = u.searchParams.get("ids");
  if (ids) return mode === "nobatch" ? json({}, 403) : json({ albums: ids.split(",").map(album) });
  const one = album(path.split("/")[2]);
  return one ? json(one) : json({}, 404);
};
