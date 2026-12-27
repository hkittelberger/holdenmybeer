/**
 * Reading and saving golf courses (migrations 018 and 019) for the admin pages.
 * It returns private values too: the day played and the note. The public page
 * must not use these functions.
 */
import type { Pool, PoolClient } from '@neondatabase/serverless';
import {
	lookAlikes,
	missing,
	type CourseFields,
	type CourseRow,
	type Pictures,
	type Position
} from '../golf/course.ts';

/** A save that can't be carried out; the message is for the curator. */
export class CourseError extends Error {}

/** It looks like a course that is already there, and nobody said it isn't. */
export class CourseLooksAdded extends CourseError {
	constructor() {
		super('This looks like a course you already have.');
	}
}

/** The course is gone, for example deleted in another tab. */
export class CourseGone extends CourseError {
	constructor() {
		super('This course has been deleted.');
	}
}

// ── reading ────────────────────────────────────────────────────────────────

const DESIGNERS = `coalesce((select array_agg(a.name order by ca.position, a.name)
	from golf_course_architects ca join golf_architects a on a.id = ca.architect_id
	where ca.course_id = c.id), '{}')`;
const PLAYED = `json_build_object('year', c.played_year, 'month', c.played_month, 'day', c.played_day)`;

export async function loadCourses(db: Pool | PoolClient): Promise<CourseRow[]> {
	const { rows } = await db.query<CourseRow>(
		`select c.id, c.name, c.former_names as "formerNames", c.city, c.region, c.country,
			c.lat, c.lng, ${PLAYED} as played, ${DESIGNERS} as architects,
			c.photo_key is not null as "hasPhoto"
		 from golf_courses c`
	);
	return rows;
}

export async function loadCourse(
	db: Pool | PoolClient,
	id: number
): Promise<CourseFields | undefined> {
	const { rows } = await db.query<CourseFields>(
		`select c.name, c.former_names as "formerNames", c.city, c.region, c.country,
			json_build_object('lat', c.lat, 'lng', c.lng, 'source', c.location_source,
				'osmType', c.osm_type, 'osmId', c.osm_id, 'bbox', c.bbox) as position,
			${PLAYED} as played, ${DESIGNERS} as architects,
			c.us_open_years as "usOpenYears", c.pga_tour_site as "pgaTourSite",
			c.college_home as "collegeHome", c.closed, c.aerial_hidden as "aerialHidden",
			coalesce(c.private_note, '') as "privateNote"
		 from golf_courses c where c.id = $1`,
		[id]
	);
	return rows[0];
}

export async function loadPictures(
	db: Pool | PoolClient,
	id: number
): Promise<Pictures | undefined> {
	const { rows } = await db.query<Pictures>(
		`select photo_key as photo, aerial_key as aerial from golf_courses where id = $1`,
		[id]
	);
	return rows[0];
}

/** For suggestions while typing. */
export async function loadArchitectNames(db: Pool | PoolClient): Promise<string[]> {
	const { rows } = await db.query<{ name: string }>(
		`select name from golf_architects order by name`
	);
	return rows.map((r) => r.name);
}

// ── checking what the form sent ────────────────────────────────────────────

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
const text = (v: unknown, max = 200): string => {
	const s = typeof v === 'string' ? squash(v) : '';
	if (s.length > max) throw new CourseError(`“${s.slice(0, 30)}…” is too long.`);
	return s;
};
/** Names once each, whatever the capitals. */
const names = (v: unknown): string[] => {
	const seen = new Map<string, string>();
	for (const name of Array.isArray(v) ? v.map((x) => text(x)) : [])
		if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
	return [...seen.values()];
};
const whole = (v: unknown): number | null => (Number.isInteger(v) ? (v as number) : null);

function readPosition(v: unknown): Position | null {
	const p = v as Position | null | undefined;
	if (!p || typeof p.lat !== 'number' || typeof p.lng !== 'number') return null;
	const { lat, lng } = p;
	if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return null;
	const osmId = whole(p.osmId);
	const osmType = (['node', 'way', 'relation'] as const).find((t) => t === p.osmType) ?? null;
	if (p.source !== 'osm' || osmId === null || osmType === null)
		return {
			lat,
			lng,
			source: p.source === 'my_maps' ? 'my_maps' : 'manual',
			osmType: null,
			osmId: null,
			bbox: null
		};
	const bbox =
		Array.isArray(p.bbox) && p.bbox.length === 4 && p.bbox.every(Number.isFinite) ? p.bbox : null;
	return { lat, lng, source: 'osm', osmType, osmId, bbox };
}

/** Rebuilds the course from allowed fields only. Throws CourseError when it can't be saved. */
export function readCourse(raw: unknown, now = new Date()): CourseFields {
	const r = (raw ?? {}) as Record<string, unknown>;
	const played = r.played as Record<string, unknown> | null | undefined;
	const year = whole(played?.year);
	const course: CourseFields = {
		name: text(r.name),
		formerNames: names(r.formerNames),
		city: text(r.city),
		region: text(r.region, 10),
		country: text(r.country, 2),
		position: readPosition(r.position),
		played: year === null ? null : { year, month: whole(played?.month), day: whole(played?.day) },
		architects: names(r.architects),
		usOpenYears:
			Array.isArray(r.usOpenYears) &&
			r.usOpenYears.every((y) => Number.isInteger(y) && y >= 1895 && y <= 2100)
				? [...new Set(r.usOpenYears as number[])].sort((a, b) => a - b)
				: null,
		pgaTourSite: r.pgaTourSite === true,
		collegeHome: r.collegeHome === null || r.collegeHome === undefined ? null : text(r.collegeHome),
		closed: r.closed === true,
		aerialHidden: r.aerialHidden === true,
		privateNote: typeof r.privateNote === 'string' ? r.privateNote.trim() : ''
	};
	// The server runs on UTC, so "today" may have started already where the curator is.
	const today = new Date(now.getTime() + 14 * 3600_000).toISOString().slice(0, 10);
	const problem = missing(course, today);
	if (problem) throw new CourseError(problem);
	return course;
}

// ── saving ─────────────────────────────────────────────────────────────────

const slugify = (s: string) =>
	s
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/&/g, ' and ')
		.replace(/['’.]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '');

/** The first free one, then `-2`, `-3`. */
async function freeSlug(db: PoolClient, table: string, wanted: string[]): Promise<string> {
	const { rows } = await db.query<{ slug: string }>(`select slug from ${table}`);
	const taken = new Set(rows.map((r) => r.slug));
	const options = wanted.filter(Boolean);
	const free = options.find((s) => !taken.has(s));
	if (free) return free;
	const base = options[0] ?? 'course';
	let n = 2;
	while (taken.has(`${base}-${n}`)) n++;
	return `${base}-${n}`;
}

async function credit(db: PoolClient, courseId: number, architects: string[]): Promise<void> {
	await db.query(`delete from golf_course_architects where course_id = $1`, [courseId]);
	for (const [position, name] of architects.entries()) {
		// "pb dye" is the P.B. Dye already there
		const slug = slugify(name);
		let { rows } = await db.query<{ id: number }>(
			`select id from golf_architects where lower(name) = lower($1) or slug = $2 limit 1`,
			[name, slug]
		);
		if (!rows.length)
			({ rows } = await db.query<{ id: number }>(
				`insert into golf_architects (slug, name) values ($1, $2) returning id`,
				[slug || (await freeSlug(db, 'golf_architects', ['architect'])), name]
			));
		await db.query(
			`insert into golf_course_architects (course_id, architect_id, position)
			 values ($1, $2, $3) on conflict do nothing`,
			[courseId, rows[0].id, position]
		);
	}
	await dropUnusedArchitects(db);
}

/** Otherwise a misspelled name would be suggested forever. */
const dropUnusedArchitects = (db: PoolClient) =>
	db.query(
		`delete from golf_architects a where not exists
		 (select 1 from golf_course_architects ca where ca.architect_id = a.id)`
	);

/** All of it, or none. */
async function transaction<T>(pool: Pool, work: (db: PoolClient) => Promise<T>): Promise<T> {
	const client = await pool.connect();
	try {
		await client.query('begin');
		const out = await work(client);
		await client.query('commit');
		return out;
	} catch (e) {
		await client.query('rollback');
		throw e;
	} finally {
		client.release();
	}
}

const COLUMNS =
	'name former_names city region country lat lng location_source osm_type osm_id bbox played_year played_month played_day closed us_open_years pga_tour_site college_home aerial_hidden private_note'.split(
		' '
	);
function values(c: CourseFields): unknown[] {
	const p = c.position!;
	const d = c.played!;
	return [
		c.name,
		c.formerNames,
		c.city,
		c.region,
		c.country,
		p.lat,
		p.lng,
		p.source,
		p.osmType,
		p.osmId,
		p.bbox,
		d.year,
		d.month,
		d.day,
		c.closed,
		c.usOpenYears,
		c.pgaTourSite,
		c.collegeHome,
		c.aerialHidden,
		c.privateNote || null
	];
}

/**
 * `different`: the look-alikes the curator said are other courses. Checked here
 * as well as in the form, so saving again after a dropped connection asks
 * instead of adding the course twice.
 */
export function addCourse(
	pool: Pool,
	course: CourseFields,
	different: number[] = [],
	photo: string | null = null
): Promise<{ id: number; count: number }> {
	return transaction(pool, async (db) => {
		await db.query(`lock table golf_courses in share row exclusive mode`);
		const rows = await loadCourses(db);
		if (lookAlikes(course, rows).some((c) => !different.includes(c.id)))
			throw new CourseLooksAdded();
		const slug = await freeSlug(db, 'golf_courses', [
			slugify(course.name),
			slugify(`${course.name} ${course.city}`),
			slugify(`${course.name} ${course.city} ${course.region}`)
		]);
		const made = await db.query<{ id: number }>(
			`insert into golf_courses (slug, photo_key, ${COLUMNS.join(', ')})
			 values ($1, $2, ${COLUMNS.map((_, i) => `$${i + 3}`).join(', ')}) returning id`,
			[slug, photo, ...values(course)]
		);
		await credit(db, made.rows[0].id, course.architects);
		return { id: made.rows[0].id, count: rows.length + 1 };
	});
}

/**
 * The slug stays, so links to the course keep working after a rename.
 * `photo`: a new photo's key, null to remove the photo, undefined to leave it.
 * An aerial view of the old position goes. Returns the files nothing uses now.
 */
export function updateCourse(
	pool: Pool,
	id: number,
	course: CourseFields,
	photo?: string | null
): Promise<{ unused: string[]; moved: boolean }> {
	return transaction(pool, async (db) => {
		const { rows } = await db.query<Position & Pictures & { country: string }>(
			`select lat, lng, bbox, country, photo_key as photo, aerial_key as aerial
			 from golf_courses where id = $1 for update`,
			[id]
		);
		const old = rows[0];
		if (!old) throw new CourseGone();
		const place = (c: { lat: number; lng: number; bbox: number[] | null }, country: string) =>
			JSON.stringify([c.lat, c.lng, c.bbox, country === 'US']);
		const moved = place(old, old.country) !== place(course.position!, course.country);
		await db.query(
			`update golf_courses set ${COLUMNS.map((c, i) => `${c} = $${i + 2}`).join(', ')},
			 updated_at = now() where id = $1`,
			[id, ...values(course)]
		);
		await db.query(`update golf_courses set photo_key = $2, aerial_key = $3 where id = $1`, [
			id,
			photo === undefined ? old.photo : photo,
			moved ? null : old.aerial
		]);
		await credit(db, id, course.architects);
		const unused = [photo === undefined ? null : old.photo, moved ? old.aerial : null];
		return { unused: unused.filter((k) => k !== null), moved };
	});
}

/** Its credits and milestone go with it. Deleting twice is fine. Returns its files. */
export function deleteCourse(pool: Pool, id: number): Promise<(string | null)[]> {
	return transaction(pool, async (db) => {
		const { rows } = await db.query<Pictures>(
			`delete from golf_courses where id = $1 returning photo_key as photo, aerial_key as aerial`,
			[id]
		);
		await dropUnusedArchitects(db);
		return rows.flatMap((r) => [r.photo, r.aerial]);
	});
}
