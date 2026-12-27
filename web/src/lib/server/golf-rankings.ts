/**
 * Golf Digest editions: saving them, and the positions of the courses on them
 * I haven't played, for the wishlist pins. Admin only.
 */
import type { Pool, PoolClient } from '@neondatabase/serverless';
import type { CourseHit } from '../golf/types.ts';
import {
	LENGTH,
	LISTS,
	likeness,
	matchList,
	rankedKey,
	startYear,
	type List,
	type Mine,
	type Ranked
} from '../golf/rankings.ts';
import { nameKey, plain } from '../golf/course.ts';
import { STATES } from '../golf/places.ts';
import { CourseError, transaction } from './golf-save.ts';

type Db = Pool | PoolClient;

export interface Edition {
	id: number;
	list: List;
	edition: string;
	startYear: number;
	played: number;
	/** the list's newest, which the site shows */
	newest: boolean;
}
export type Entry = Ranked & { courseId: number | null };

// ── reading ────────────────────────────────────────────────────────────────

/** Public first, newest first. */
export async function loadEditions(db: Db): Promise<Edition[]> {
	const { rows } = await db.query<Edition>(
		`select e.id, e.list, e.edition, e.start_year as "startYear",
			(select count(course_id)::int from golf_ranking_entries where edition_id = e.id) as played,
			row_number() over (partition by e.list order by e.start_year desc, e.id desc) = 1 as newest
		 from golf_ranking_editions e order by e.list desc, e.start_year desc, e.id desc`
	);
	return rows;
}

export async function loadEntries(db: Db, editionId: number): Promise<Entry[]> {
	const { rows } = await db.query<Entry>(
		`select rank, name, coalesce(city, '') as city, coalesce(region, '') as region,
			course_id as "courseId"
		 from golf_ranking_entries where edition_id = $1 order by rank`,
		[editionId]
	);
	return rows;
}

/** What listed courses were matched to before, as [rankedKey, course]. The newest edition wins. */
export async function loadKnown(db: Db): Promise<[string, number][]> {
	const { rows } = await db.query<{ name: string; region: string; id: number }>(
		`select n.name, coalesce(n.region, '') as region, n.course_id as id
		 from golf_ranking_entries n join golf_ranking_editions e on e.id = n.edition_id
		 where n.course_id is not null order by e.start_year, e.id`
	);
	return [...new Map(rows.map((r) => [rankedKey(r), r.id]))];
}

// ── saving ─────────────────────────────────────────────────────────────────

const text = (v: unknown): string =>
	typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 200) : '';

/** Which course holds which rank. Throws CourseError when one is used twice. */
function readMatches(raw: unknown): Map<number, number> {
	const matches = new Map<number, number>();
	for (const pair of Array.isArray(raw) ? raw : []) {
		const [rank, id] = Array.isArray(pair) ? pair : [];
		if (Number.isInteger(rank) && Number.isInteger(id)) matches.set(rank, id);
	}
	if (new Set(matches.values()).size !== matches.size)
		throw new CourseError('One of your courses is matched to two ranks.');
	return matches;
}

export interface NewEdition {
	list: List;
	edition: string;
	startYear: number;
	ranked: Ranked[];
	matches: Map<number, number>;
}

/** Rebuilds the edition from what the page sent. Throws CourseError unless all 100 are there. */
export function readEdition(raw: unknown): NewEdition {
	const r = (raw ?? {}) as Record<string, unknown>;
	const edition = text(r.edition);
	const year = startYear(edition);
	if (r.list !== 'public' && r.list !== 'overall') throw new CourseError('Pick a list.');
	if (year === null) throw new CourseError('Write the edition like 2027-28.');
	const ranked = (Array.isArray(r.ranked) ? r.ranked : []).map((x): Ranked => {
		const e = (x ?? {}) as Record<string, unknown>;
		return { rank: Number(e.rank), name: text(e.name), city: text(e.city), region: text(e.region) };
	});
	const ranks = new Set(ranked.map((e) => e.rank));
	const all = Array.from({ length: LENGTH }, (_, i) => i + 1).every((n) => ranks.has(n));
	if (!all || ranked.length !== LENGTH || !ranked.every((e) => e.name && STATES[e.region]))
		throw new CourseError(`The list needs ranks 1 to ${LENGTH}, each with a name and a state.`);
	return { list: r.list, edition, startYear: year, ranked, matches: readMatches(r.matches) };
}

async function setMatches(db: PoolClient, editionId: number, matches: Map<number, number>) {
	const ids = [...matches.values()];
	const { rows } = await db.query<{ n: number }>(
		`select count(*)::int as n from golf_courses where id = any($1)`,
		[ids]
	);
	if (rows[0].n !== ids.length)
		throw new CourseError('One of the matched courses has been deleted. Reload the page.');
	// cleared first: two ranks may be swapping their courses
	await db.query(`update golf_ranking_entries set course_id = null where edition_id = $1`, [
		editionId
	]);
	await db.query(
		`update golf_ranking_entries n set course_id = m.id
		 from unnest($2::int[], $3::int[]) as m(rank, id)
		 where n.edition_id = $1 and n.rank = m.rank`,
		[editionId, [...matches.keys()], ids]
	);
}

export function saveEdition(pool: Pool, e: NewEdition): Promise<{ id: number }> {
	return transaction(pool, async (db) => {
		const made = await db.query<{ id: number }>(
			`insert into golf_ranking_editions (list, edition, start_year) values ($1, $2, $3)
			 on conflict (list, edition) do nothing returning id`,
			[e.list, e.edition, e.startYear]
		);
		if (!made.rows.length)
			throw new CourseError(
				`${LISTS[e.list].short} ${e.edition} is here already. To enter it again, open it and delete it first.`
			);
		const { id } = made.rows[0];
		const places = await knownPlaces(db);
		const at = e.ranked.map((r) => places.get(rankedKey(r)));
		await db.query(
			`insert into golf_ranking_entries (edition_id, rank, name, city, region, lat, lng)
			 select $1, r, n, nullif(c, ''), s, la, ln
			 from unnest($2::int[], $3::text[], $4::text[], $5::text[], $6::float8[], $7::float8[])
				as x(r, n, c, s, la, ln)`,
			[
				id,
				e.ranked.map((r) => r.rank),
				e.ranked.map((r) => r.name),
				e.ranked.map((r) => r.city),
				e.ranked.map((r) => r.region),
				at.map((p) => p?.lat ?? null),
				at.map((p) => p?.lng ?? null)
			]
		);
		await setMatches(db, id, e.matches);
		return { id };
	});
}

export function updateMatches(pool: Pool, id: number, raw: unknown): Promise<void> {
	const matches = readMatches(raw);
	return transaction(pool, async (db) => {
		const { rows } = await db.query(
			`select 1 from golf_ranking_editions where id = $1 for update`,
			[id]
		);
		if (!rows.length) throw new CourseError('This edition has been deleted.');
		await setMatches(db, id, matches);
	});
}

export const deleteEdition = (pool: Pool, id: number) =>
	pool.query(`delete from golf_ranking_editions where id = $1`, [id]);

export interface RankFound {
	list: List;
	edition: string;
	rank: number;
}

/**
 * A course I just added may be on the lists already. Only certain matches: the
 * others wait for me to open the edition. Returns its ranks on the newest
 * editions, to say so.
 */
export async function linkNewCourse(db: PoolClient, course: Mine): Promise<RankFound[]> {
	const linked: RankFound[] = [];
	for (const e of await loadEditions(db)) {
		const free = (await loadEntries(db, e.id)).filter((n) => n.courseId === null);
		for (const [rank, m] of matchList(free, [course])) {
			if (m.sure === null) continue;
			await db.query(
				`update golf_ranking_entries set course_id = $3 where edition_id = $1 and rank = $2`,
				[e.id, rank, course.id]
			);
			if (e.newest) linked.push({ list: e.list, edition: e.edition, rank });
		}
	}
	return linked;
}

// ── positions for the wishlist pins ────────────────────────────────────────

interface Place {
	lat: number;
	lng: number;
}

/** Positions found before, by `rankedKey`: each course is looked up once, not once an edition. */
async function knownPlaces(db: Db): Promise<Map<string, Place>> {
	const { rows } = await db.query<Place & { name: string; region: string }>(
		`select name, coalesce(region, '') as region, lat, lng
		 from golf_ranking_entries where lat is not null order by edition_id`
	);
	return new Map(rows.map((r) => [rankedKey(r), { lat: r.lat, lng: r.lng }]));
}

export interface Wanted extends Ranked {
	key: string;
	list: List;
	lat: number | null;
	lng: number | null;
	/** the lookup was tried already */
	checked: boolean;
}

/** The courses I haven't played on the newest editions, once each: public ranks first. */
export async function loadWanted(db: Db): Promise<Wanted[]> {
	const { rows } = await db.query<Omit<Wanted, 'key'>>(
		`select n.rank, n.name, coalesce(n.city, '') as city, coalesce(n.region, '') as region,
			e.list, n.lat, n.lng, n.position_checked_at is not null as checked
		 from golf_ranking_entries n join golf_ranking_editions e on e.id = n.edition_id
		 where n.course_id is null and e.id in (select distinct on (list) id
			from golf_ranking_editions order by list, start_year desc, id desc)
		 order by e.list desc, n.rank`
	);
	const once = new Map<string, Wanted>();
	for (const r of rows) {
		const key = rankedKey(r);
		if (!once.has(key)) once.set(key, { ...r, key });
	}
	return [...once.values()];
}

/** For this course on every edition. `null`: looked for, not found. */
export async function setPlace(db: Db, key: string, at: Place | null): Promise<void> {
	const { rows } = await db.query<{ edition: number; rank: number; name: string; region: string }>(
		`select edition_id as edition, rank, name, coalesce(region, '') as region
		 from golf_ranking_entries`
	);
	const these = rows.filter((r) => rankedKey(r) === key);
	if (!these.length) throw new CourseError('That course isn’t on a list any more.');
	await db.query(
		`update golf_ranking_entries n set position_checked_at = now(),
			lat = coalesce($3, n.lat), lng = coalesce($4, n.lng)
		 from unnest($1::int[], $2::int[]) as x(edition, rank)
		 where n.edition_id = x.edition and n.rank = x.rank`,
		[these.map((r) => r.edition), these.map((r) => r.rank), at?.lat ?? null, at?.lng ?? null]
	);
}

/** The search result that is this course, if one surely is. */
export function pickHit(listed: Ranked, hits: CourseHit[]): CourseHit | undefined {
	return hits
		.filter((h) => h.country === 'US' && h.region === listed.region)
		.map((h) => ({ h, like: likeness(listed, h.name), city: plain(h.city) === plain(listed.city) }))
		.filter((x) => x.like > 0)
		.sort((a, b) => b.like - a.like || Number(b.city) - Number(a.city))[0]?.h;
}

type Search = (
	text: string,
	city: string,
	enough: (hits: CourseHit[]) => boolean
) => Promise<CourseHit[]>;

/** The whole name, then the course without its resort, then the resort: its other courses are close. */
function searchNames(name: string): string[] {
	const [, resort, course] = name.match(/^(.+?)(?::\s+|\s*\()(.+?)\)?$/) ?? [];
	const names = [name.replace(/[:()]/g, ' ')];
	// "Lower" or "East" alone finds anything
	if (course && nameKey(course).length > 6) names.push(course);
	if (resort) names.push(resort);
	return names;
}

/** Looks up the next course without a position. Undefined when there are none left. */
export async function findNextPlace(
	db: Db,
	search: Search
): Promise<{ name: string; found: string | null; left: number } | undefined> {
	const todo = (await loadWanted(db)).filter((w) => w.lat === null && !w.checked);
	const next = todo[0];
	if (!next) return undefined;
	const sure = (hits: CourseHit[]) =>
		hits.some((h) => h.region === next.region && likeness(next, h.name) >= 2);
	const near = `${next.city} ${STATES[next.region] ?? ''}`;
	let hit: CourseHit | undefined;
	for (const text of searchNames(next.name)) {
		hit = pickHit(next, await search(text, near, sure));
		if (hit) break;
	}
	await setPlace(db, next.key, hit ? { lat: hit.lat, lng: hit.lng } : null);
	return { name: next.name, found: hit?.name ?? null, left: todo.length - 1 };
}
