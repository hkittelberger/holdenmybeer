/** What a course is, and the rules for saving one. The form and the server share them. */
import { regionKey, regionName } from './places.ts';

export interface Position {
	lat: number;
	lng: number;
	/** where it came from: the search, the old My Maps pins, or pasted */
	source: 'osm' | 'my_maps' | 'manual';
	osmType: 'node' | 'way' | 'relation' | null;
	osmId: number | null;
	/** the course's outline: west, south, east, north */
	bbox: number[] | null;
}

/** The first time I played it. The day stays private. */
export interface Played {
	year: number;
	month: number | null;
	day: number | null;
}

/** Everything the form can change. `null` means not filled in yet. */
export interface CourseFields {
	name: string;
	formerNames: string[];
	city: string;
	region: string;
	country: string;
	position: Position | null;
	played: Played | null;
	architects: string[];
	/** null: marked as a US Open course, but without a year that can be read */
	usOpenYears: number[] | null;
	pgaTourSite: boolean;
	/** null: not a college's home course. Empty: it is, but the school is missing */
	collegeHome: string | null;
	closed: boolean;
	/** show the state outline instead of the aerial view */
	aerialHidden: boolean;
	privateNote: string;
}

/** Keys in the photo bucket. */
export interface Pictures {
	photo: string | null;
	aerial: string | null;
}
export const photoUrl = (key: string): string => `/golf-photos/${key}`;

/** One row of the admin list. Also what the duplicate check looks at. */
export interface CourseRow {
	id: number;
	name: string;
	formerNames: string[];
	city: string;
	region: string;
	country: string;
	lat: number;
	lng: number;
	played: Played;
	architects: string[];
	hasPhoto: boolean;
}

export const NOTE_MAX = 1000;

// ── dates ──────────────────────────────────────────────────────────────────

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/** As the public page shows it: "Jul 2026", or "2026" when that's all there is. */
export const whenPlayed = (p: Pick<Played, 'year' | 'month'>): string =>
	p.month ? `${MONTHS[p.month - 1]} ${p.year}` : String(p.year);

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** A date someone could have played on: real, and not after `today` (2026-12-27). */
export function realDate({ year, month, day }: Played, today: string): boolean {
	if (!Number.isInteger(year) || year < 1900 || (day && !month)) return false;
	if (month !== null && !(Number.isInteger(month) && month >= 1 && month <= 12)) return false;
	if (day !== null) {
		const last = new Date(Date.UTC(year, month!, 0)).getUTCDate();
		if (!Number.isInteger(day) || day < 1 || day > last) return false;
	}
	const text = [pad(year, 4), month && pad(month), day && pad(day)].filter(Boolean).join('-');
	return text <= today.slice(0, text.length);
}

// ── positions ──────────────────────────────────────────────────────────────

/** Reads `43.2449, -88.4018`, as copied from Google Maps. */
export function parseCoordinates(text: string): { lat: number; lng: number } | { error: string } {
	const m = text
		.trim()
		.match(
			/^\(?\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([NS])?\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?\s*\)?$/i
		);
	if (!m) return { error: 'That needs two numbers, like 43.2449, -88.4018.' };
	const number = (value: string, letter = '') =>
		/[SW]/i.test(letter) ? -Math.abs(Number(value)) : Number(value);
	const lat = number(m[1], m[2]);
	const lng = number(m[3], m[4]);
	if (Math.abs(lat) > 90 || Math.abs(lng) > 180)
		return { error: 'That isn’t a place on Earth. The first number is the latitude.' };
	if (![m[1], m[3]].every((n) => /\.\d\d/.test(n)))
		return { error: 'Those numbers are too rounded to find a course. Copy the longer ones.' };
	return { lat, lng };
}

export function miles(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
	const rad = Math.PI / 180;
	const h =
		Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
		Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
	return 7917.5 * Math.asin(Math.sqrt(h));
}

// ── names and duplicates ───────────────────────────────────────────────────

export const plain = (s: string): string =>
	s
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/['’.]/g, '')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();

const COMMON = new Set(
	'the a at of and golf club country course courses links resort cc gc'.split(' ')
);

/** A name without the words most courses share: "Yale Golf Course" is "yale". */
export function nameKey(name: string): string {
	const all = plain(name);
	return (
		all
			.split(' ')
			.filter((w) => !COMMON.has(w))
			.join(' ') || all
	);
}

/** Added already? Same name, or within 2 miles. Often a second course at one club, so only ask. */
export function lookAlikes(
	course: { name: string; position: { lat: number; lng: number } | null },
	rows: CourseRow[]
): CourseRow[] {
	const key = nameKey(course.name);
	return rows
		.map((row) => ({
			row,
			named: key !== '' && [row.name, ...row.formerNames].some((n) => nameKey(n) === key),
			away: course.position ? miles(course.position, row) : Infinity
		}))
		.filter((x) => x.named || x.away <= 2)
		.sort((a, b) => Number(b.named) - Number(a.named) || a.away - b.away)
		.map((x) => x.row);
}

/** Every word has to match the name, an old name, the place, an architect or the year. */
export function matchesSearch(row: CourseRow, query: string): boolean {
	const text = plain(
		[
			row.name,
			...row.formerNames,
			row.city,
			row.region,
			regionName(row),
			whenPlayed(row.played),
			...row.architects
		].join(' ')
	);
	return plain(query)
		.split(' ')
		.every((w) => text.includes(w));
}

/** Newest first. Without a month it goes after the year's dated ones. */
export const newestFirst = (a: CourseRow, b: CourseRow): number =>
	b.played.year - a.played.year ||
	(b.played.month ?? 0) - (a.played.month ?? 0) ||
	(b.played.day ?? 0) - (a.played.day ?? 0) ||
	a.name.localeCompare(b.name);

// ── saving ─────────────────────────────────────────────────────────────────

/** Years from "1999, 2005"; null when something in it isn't a year. */
export function parseYears(text: string): number[] | null {
	const years = text.split(/[\s,;&]+/).filter(Boolean);
	if (!years.length || !years.every((y) => /^\d{4}$/.test(y) && +y >= 1895 && +y <= 2100))
		return null;
	return [...new Set(years.map(Number))].sort((a, b) => a - b);
}

/** What still stops this course from being saved, or nothing. */
export function missing(c: CourseFields, today: string): string {
	if (!c.name) return 'Add a name to save.';
	if (!regionKey(c)) return 'Pick a state or country to save.';
	if (!c.position) return 'Add the coordinates to save.';
	if (!c.played) return 'Add the date to save.';
	if (!realDate(c.played, today)) return 'Check the date to save. It can’t be in the future.';
	if (c.usOpenYears === null) return 'Add the US Open year to save.';
	if (c.collegeHome === '') return 'Add the school to save.';
	if (c.privateNote.length > NOTE_MAX) return `Shorten the note to ${NOTE_MAX} characters to save.`;
	return '';
}
