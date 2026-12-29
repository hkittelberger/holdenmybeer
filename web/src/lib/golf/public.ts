/** What the public page gets. Only fields named here ever leave the server. */
import { regionName, STATES, type Region } from './places.ts';
import type { List } from './rankings.ts';

/** How many courses I'm trying to play. */
export const GOAL = 500;

export interface PublicCourse extends Region {
	slug: string;
	name: string;
	formerNames: string[];
	city: string;
	/** for its pin; courses at one clubhouse share one */
	lat: number;
	lng: number;
	/** the first time I played it. Never the day */
	year: number;
	month: number | null;
	architects: string[];
	usOpenYears: number[];
	pgaTourSite: boolean;
	collegeHome: string | null;
	closed: boolean;
	/** null for every course until all ten are picked */
	top10: number | null;
	/** keys in the photo bucket: my own picture, and the view from above */
	photo: string | null;
	aerial: string | null;
	/** its place on each list: now (null when it has dropped off), and its best */
	ranks: { list: List; now: number | null; best: number }[];
}

export interface PublicPick extends Region {
	name: string;
	city: string;
	/** for its pin; null until it is found */
	lat: number | null;
	lng: number | null;
}

export interface PublicList {
	edition: string;
	/** `slug`: my course, when I've played it */
	courses: {
		rank: number;
		name: string;
		city: string;
		region: string;
		lat: number | null;
		lng: number | null;
		slug: string | null;
	}[];
}

export interface PublicGolf {
	/** newest first */
	courses: PublicCourse[];
	/** null when several share the newest date, so nobody can say */
	latest: string | null;
	milestones: { number: number; slug: string }[];
	picks: PublicPick[];
	/** the newest 100 Greatest Public; null until one is entered */
	top100: PublicList | null;
	/** this year, in New York */
	thisYear: number;
}

/** "France", "Canada and France", "Canada, France and 2 more" */
export function listed(names: string[]): string {
	if (names.length > 3) return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
	return names.length > 1
		? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
		: (names[0] ?? '');
}

/** How many courses in each place, most first. */
export function countBy(courses: Region[]): { region: string; country: string; count: number }[] {
	const found = new Map<string, { region: string; country: string; count: number }>();
	for (const { region, country } of courses) {
		const key = `${country}-${region}`;
		const place = found.get(key) ?? { region, country, count: 0 };
		place.count++;
		found.set(key, place);
	}
	return [...found.values()].sort(
		(a, b) => b.count - a.count || regionName(a).localeCompare(regionName(b))
	);
}

export interface Farthest {
	side: 'North' | 'South' | 'East' | 'West';
	/** more than one when they share a clubhouse */
	courses: PublicCourse[];
}
/** The farthest I've played each way, in the United States. */
export function farthest(courses: PublicCourse[]): Farthest[] {
	const us = courses.filter((c) => c.country === 'US');
	if (!us.length) return [];
	const most = (by: (c: PublicCourse) => number) => {
		const c = us.reduce((a, b) => (by(b) > by(a) ? b : a));
		return us
			.filter((o) => o.lat === c.lat && o.lng === c.lng)
			.sort((a, b) => a.name.localeCompare(b.name));
	};
	return [
		{ side: 'North', courses: most((c) => c.lat) },
		{ side: 'South', courses: most((c) => -c.lat) },
		{ side: 'East', courses: most((c) => c.lng) },
		{ side: 'West', courses: most((c) => -c.lng) }
	];
}

/** One of the fifty. DC has a code too, but isn't a state. */
export const isState = (r: Region): boolean =>
	r.country === 'US' && r.region !== 'DC' && r.region in STATES;

/** The line under "to the pin". */
export function pace(years: number[], thisYear: number): string {
	const played = years.length;
	if (played >= GOAL) return `${GOAL} came in ${[...years].sort((a, b) => a - b)[GOAL - 1]}`;
	if (!played) return '';
	const perYear = played / Math.max(1, thisYear - Math.min(...years));
	return `At this pace, ${GOAL} comes in ${Math.floor(thisYear + (GOAL - played) / perYear)}`;
}

/** Every designer, most first. Co-designers each get the credit. */
export function byArchitect(
	courses: { architects: string[] }[]
): { name: string; count: number }[] {
	const found = new Map<string, number>();
	for (const name of courses.flatMap((c) => c.architects))
		found.set(name, (found.get(name) ?? 0) + 1);
	return [...found]
		.map(([name, count]) => ({ name, count }))
		.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** From my first year to this one, with the empty years in between. */
export function perYear(courses: { year: number }[], thisYear: number) {
	if (!courses.length) return [];
	const years = courses.map((c) => c.year);
	const [first, last] = [Math.min(...years), Math.max(thisYear, ...years)];
	return Array.from({ length: last - first + 1 }, (_, i) => ({
		year: first + i,
		value: years.filter((y) => y === first + i).length
	}));
}
