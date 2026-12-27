/**
 * Finding a golf course by name. `searchCourses()` is all the rest of the site
 * knows about, so another service can take over by changing this file only.
 *
 * Today that is OpenStreetMap's Nominatim. Its rules
 * (https://operations.osmfoundation.org/policies/nominatim/):
 *  - only when the curator presses Search, never while typing
 *  - at most one request a second, with a User-Agent naming the site
 *  - save the answers (`golf_lookup_cache`)
 *  - show "© OpenStreetMap contributors" wherever the positions are used
 *  - be able to stop without a new version: set COURSE_LOOKUP_URL to `off`,
 *    or to another Nominatim server
 */
import type { Pool, PoolClient } from '@neondatabase/serverless';
import type { CourseHit } from '$lib/golf/types';

export const OSM_CREDIT = '© OpenStreetMap contributors';
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const USER_AGENT = 'holdenmybeer.me course lookup';
const GAP_MS = 1100;

/** The lookup is off or not answering; the message is for the curator. */
export class CourseLookupError extends Error {}

interface Place {
	osm_type: string;
	osm_id: number;
	lat: string;
	lon: string;
	category: string;
	type: string;
	name: string;
	/** south, north, west, east */
	boundingbox: [string, string, string, string];
	address?: Record<string, string>;
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

function toHit(p: Place): CourseHit | null {
	if (p.category !== 'leisure' || p.type !== 'golf_course' || !p.name) return null;
	const a = p.address ?? {};
	const country = (a.country_code ?? '').toUpperCase();
	const [south, north, west, east] = p.boundingbox.map(Number);
	return {
		osmType: p.osm_type as CourseHit['osmType'],
		osmId: p.osm_id,
		name: p.name,
		city: a.city ?? a.town ?? a.village ?? a.hamlet ?? a.municipality ?? a.county ?? '',
		region: country === 'US' ? (a['ISO3166-2-lvl4'] ?? '').replace('US-', '') : country,
		country,
		lat: Number(p.lat),
		lng: Number(p.lon),
		bbox: [west, south, east, north]
	};
}

/** The words that tell one course from another. */
const coreWords = (name: string): string[] =>
	name
		.replace(/[^\p{L}\p{N}' ]/gu, ' ')
		.replace(/\b(the|at|golf|club|country|course|links|cc|gc)\b/gi, ' ')
		.split(' ')
		.filter(Boolean);

/**
 * The searches to try, in order. Nominatim matches every word, so "Fair Oaks
 * Ranch Golf Country Club" finds nothing: the map says "Fair Oaks". Each search
 * asks for less. "golf course" at the end makes it look for golf courses.
 */
export function searchPlan(text: string, city = ''): string[] {
	const name = squash(text);
	const core = coreWords(name);
	const plan = [name];
	if (core.length) plan.push(`${core.join(' ')} golf course`);
	if (city.trim()) plan.push(`${core.join(' ') || name} golf course, ${squash(city)}`);
	if (core.length > 2) {
		const short = `${core.slice(0, 2).join(' ')} golf course`;
		if (city.trim()) plan.push(`${short}, ${squash(city)}`);
		plan.push(short);
	}
	return [...new Set(plan)];
}

// One at a time and spaced out, within this Worker instance. One curator
// pressing a button is far below the limit; this covers the retries.
let queue: Promise<unknown> = Promise.resolve();
let last = 0;

function ask(base: string, query: string): Promise<Place[]> {
	const run = queue.then(async () => {
		const wait = last + GAP_MS - Date.now();
		if (wait > 0) await new Promise((r) => setTimeout(r, wait));
		const params = new URLSearchParams({
			q: query,
			format: 'jsonv2',
			addressdetails: '1',
			limit: '20'
		});
		try {
			const res = await fetch(`${base}?${params}`, {
				headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'en' },
				signal: AbortSignal.timeout(10_000)
			});
			if (!res.ok) throw new Error(`status ${res.status}`);
			return (await res.json()) as Place[];
		} catch (e) {
			console.error('course lookup failed', e);
			throw new CourseLookupError('The course search is not answering. Try again in a minute.');
		} finally {
			last = Date.now();
		}
	});
	queue = run.catch(() => {});
	return run;
}

/**
 * Golf courses matching a name, best first. `city` can also be a state. An empty
 * list means none found. `enough` decides when to stop trying simpler searches;
 * without it, when a result has the name's words.
 */
export async function searchCourses(
	db: Pool | PoolClient,
	text: string,
	{
		city = '',
		url = '',
		enough
	}: { city?: string; url?: string; enough?: (hits: CourseHit[]) => boolean } = {}
): Promise<CourseHit[]> {
	if (url === 'off') throw new CourseLookupError('The course search is switched off.');
	if (squash(text).length < 2) return [];

	const core = coreWords(text).map((w) => w.toLowerCase());
	const named = (h: CourseHit) => core.every((w) => h.name.toLowerCase().includes(w));
	const found = new Map<string, CourseHit>();
	for (const query of searchPlan(text, city)) {
		const key = query.toLowerCase();
		const saved = await db.query<{ results: CourseHit[] }>(
			// "Not found" is asked again after a week: the map keeps growing.
			`select results from golf_lookup_cache where query = $1
			 and (results <> '[]' or fetched_at > now() - interval '7 days')`,
			[key]
		);
		let hits = saved.rows[0]?.results;
		if (!hits) {
			hits = (await ask(url || NOMINATIM, query)).flatMap((p) => toHit(p) ?? []);
			await db.query(
				`insert into golf_lookup_cache (query, results) values ($1, $2)
				 on conflict (query) do update set results = excluded.results, fetched_at = now()`,
				[key, JSON.stringify(hits)]
			);
		}
		for (const h of hits) found.set(`${h.osmType}/${h.osmId}`, h);
		// A result under another name may be a neighbor, so keep looking.
		if (enough ? enough(hits) : hits.some(named)) break;
	}
	return [...found.values()].sort((a, b) => Number(named(b)) - Number(named(a)));
}
