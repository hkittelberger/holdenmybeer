/**
 * OpenStreetMap lookups for the one-time golf import.
 * Policy: https://operations.osmfoundation.org/policies/nominatim/
 * One request a second at most, one at a time, and every answer (including
 * "nothing found") is saved so a second run asks nothing again.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

export type Place = {
  osm_type: string; osm_id: number; lat: string; lon: string; category: string; type: string; name: string; display_name: string;
  /** south, north, west, east */
  boundingbox: [string, string, string, string];
  address?: Record<string, string>;
};

export class Nominatim {
  asked = 0;
  private cache: Record<string, Place[]>;
  private last = 0;
  private path: string;
  constructor(path: string) {
    this.path = path;
    this.cache = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  }

  async search(params: Record<string, string>): Promise<Place[]> {
    const query = new URLSearchParams({ ...params, format: "jsonv2", addressdetails: "1" });
    query.sort();
    const key = query.toString();
    if (this.cache[key]) return this.cache[key];
    const wait = this.last + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.last = Date.now();
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${key}`, {
      headers: { "User-Agent": "holdenmybeer.me golf course import (one-time)", "Accept-Language": "en" },
      signal: AbortSignal.timeout(30_000),
    });
    // Stop the whole run rather than retry: a refusal means slow down.
    if (!res.ok) throw new Error(`Nominatim answered ${res.status} for ${key}. Saved answers are kept; run again later.`);
    this.last = Date.now();
    this.asked++;
    this.cache[key] = (await res.json()) as Place[];
    writeFileSync(`${this.path}.tmp`, JSON.stringify(this.cache, null, 1));
    renameSync(`${this.path}.tmp`, this.path);
    return this.cache[key];
  }
}

export const isGolfCourse = (p: Place) => p.category === "leisure" && p.type === "golf_course";
