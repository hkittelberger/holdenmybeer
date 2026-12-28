/** Saving the top 10, the milestones and the wishlist, and the admin home's counts. Admin only. */
import type { Pool, PoolClient } from '@neondatabase/serverless';
import { nameKey } from '../golf/course.ts';
import {
	MILESTONES,
	TOP,
	type Milestones,
	type NewPick,
	type Pick,
	type TopTen
} from '../golf/highlights.ts';
import { regionKey } from '../golf/places.ts';
import { loadEditions, type Edition } from './golf-rankings.ts';
import { CourseError, transaction } from './golf-save.ts';

type Db = Pool | PoolClient;
const isId = (x: unknown): x is number => Number.isInteger(x) && (x as number) > 0;

async function allThere(db: Db, ids: number[]): Promise<void> {
	if (new Set(ids).size !== ids.length) throw new CourseError('One course is in it twice.');
	const { rows } = await db.query<{ n: number }>(
		`select count(*)::int as n from golf_courses where id = any($1)`,
		[ids]
	);
	if (rows[0].n !== ids.length)
		throw new CourseError('One of the courses has been deleted. Reload the page.');
}

// ── top 10 ─────────────────────────────────────────────────────────────────

export async function loadTopTen(db: Db): Promise<TopTen> {
	const { rows } = await db.query<{ id: number; rank: number }>(
		`select id, top10_rank as rank from golf_courses where top10_rank is not null`
	);
	const top: TopTen = Array(TOP).fill(null);
	for (const r of rows) top[r.rank - 1] = r.id;
	return top;
}

export function saveTopTen(pool: Pool, raw: unknown): Promise<void> {
	if (!Array.isArray(raw) || raw.length !== TOP || !raw.every((x) => x === null || isId(x)))
		throw new CourseError('That isn’t a list of ten places. Reload the page.');
	const filled = raw.flatMap((id, i) => (id === null ? [] : [{ id: id as number, rank: i + 1 }]));
	const ids = filled.map((f) => f.id);
	return transaction(pool, async (db) => {
		// one at a time, so two tabs can't end up mixed
		await db.query(`lock table golf_courses in share row exclusive mode`);
		await allThere(db, ids);
		// cleared first: no two courses may hold one place, not even for a moment
		await db.query(`update golf_courses set top10_rank = null where top10_rank is not null`);
		await db.query(
			`update golf_courses c set top10_rank = x.rank
			 from unnest($1::int[], $2::int[]) as x(id, rank) where c.id = x.id`,
			[ids, filled.map((f) => f.rank)]
		);
	});
}

// ── milestones ─────────────────────────────────────────────────────────────

export async function loadMilestones(db: Db): Promise<Milestones> {
	const { rows } = await db.query<{ number: number; id: number }>(
		`select number, course_id as id from golf_milestones order by number`
	);
	return rows.map((r) => [r.number, r.id]);
}

export function saveMilestones(pool: Pool, raw: unknown): Promise<void> {
	const list = (Array.isArray(raw) ? raw : [null]) as Milestones;
	const numbers = list.map((x) => (Array.isArray(x) ? x[0] : 0));
	if (
		!numbers.every((n) => MILESTONES.includes(n)) ||
		new Set(numbers).size !== numbers.length ||
		!list.every((x) => isId(x[1]))
	)
		throw new CourseError('Those aren’t milestones. Reload the page.');
	const ids = list.map((x) => x[1]);
	return transaction(pool, async (db) => {
		await db.query(`lock table golf_milestones in share row exclusive mode`);
		await allThere(db, ids);
		await db.query(`delete from golf_milestones`);
		await db.query(
			`insert into golf_milestones (number, course_id) select * from unnest($1::int[], $2::int[])`,
			[numbers, ids]
		);
	});
}

// ── wishlist ───────────────────────────────────────────────────────────────

/** Last added first. */
export async function loadPicks(db: Db): Promise<Pick[]> {
	const { rows } = await db.query<Pick>(
		`select id, name, coalesce(city, '') as city, coalesce(region, '') as region, country,
			lat, lng, position
		 from golf_wishlist_picks order by position desc, id desc`
	);
	return rows;
}

/** Rebuilds the pick from allowed fields only. Throws CourseError when it can't be saved. */
export function readPick(raw: unknown): NewPick & { position: number | null } {
	const r = (raw ?? {}) as Record<string, unknown>;
	const text = (v: unknown) =>
		typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
	const pick = {
		name: text(r.name),
		city: text(r.city),
		region: text(r.region),
		country: text(r.country),
		lat: r.lat as number,
		lng: r.lng as number,
		// an undone removal goes back to its place
		position: Number.isInteger(r.position) && Number(r.position) >= 0 ? Number(r.position) : null
	};
	if (!pick.name) throw new CourseError('It needs a name.');
	if (!regionKey(pick)) throw new CourseError('It needs a state or country.');
	const on = (v: unknown, max: number) => typeof v === 'number' && Math.abs(v) <= max;
	if (!on(pick.lat, 90) || !on(pick.lng, 180)) throw new CourseError('It needs a position.');
	return pick;
}

export function addPick(pool: Pool, pick: ReturnType<typeof readPick>): Promise<{ id: number }> {
	return transaction(pool, async (db) => {
		await db.query(`lock table golf_wishlist_picks in share row exclusive mode`);
		const same = (c: { name: string; region: string; country: string }) =>
			nameKey(c.name) === nameKey(pick.name) && regionKey(c) === regionKey(pick);
		if ((await loadPicks(db)).some(same))
			throw new CourseError(`${pick.name} is on your wishlist already.`);
		const played = await db.query<{ name: string; region: string; country: string }>(
			`select name, region, country from golf_courses`
		);
		if (played.rows.some(same)) throw new CourseError(`You’ve played ${pick.name} already.`);
		const { rows } = await db.query<{ id: number }>(
			`insert into golf_wishlist_picks (name, city, region, country, lat, lng, position)
			 values ($1, nullif($2, ''), $3, $4, $5, $6,
				coalesce($7, (select coalesce(max(position), 0) + 1 from golf_wishlist_picks)))
			 returning id`,
			[pick.name, pick.city, pick.region, pick.country, pick.lat, pick.lng, pick.position]
		);
		return rows[0];
	});
}

/** Removing twice is fine. */
export const removePick = (db: Db, id: number) =>
	db.query(`delete from golf_wishlist_picks where id = $1`, [id]);

// ── admin home ─────────────────────────────────────────────────────────────

export interface Summary {
	courses: number;
	noArchitect: number;
	noPhoto: number;
	/** the newest year with a course, and how many it has */
	year: number | null;
	inYear: number;
	top: number;
	milestones: number[];
	picks: number;
	editions: Edition[];
	reviews: number;
}

export async function loadSummary(db: Db): Promise<Summary> {
	const [counts, milestones, editions] = await Promise.all([
		db.query<Omit<Summary, 'milestones' | 'editions'>>(
			`with c as (select *, max(played_year) over () as newest from golf_courses)
			 select count(*)::int as courses,
				count(*) filter (where not exists
					(select 1 from golf_course_architects a where a.course_id = c.id))::int as "noArchitect",
				count(*) filter (where photo_key is null)::int as "noPhoto",
				max(newest) as year,
				count(*) filter (where played_year = newest)::int as "inYear",
				count(top10_rank)::int as top,
				(select count(*)::int from golf_wishlist_picks) as picks,
				(select count(*)::int from reviews) as reviews
			 from c`
		),
		loadMilestones(db),
		loadEditions(db)
	]);
	return { ...counts.rows[0], milestones: milestones.map(([n]) => n), editions };
}
