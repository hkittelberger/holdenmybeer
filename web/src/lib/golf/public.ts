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
	/** the first time I played it. Never the day */
	year: number;
	month: number | null;
	architects: string[];
	usOpenYears: number[];
	pgaTourSite: boolean;
	collegeHome: string | null;
	closed: boolean;
	top10: number | null;
	/** its place on each list: now (null when it has dropped off), and its best */
	ranks: { list: List; now: number | null; best: number }[];
}

export interface PublicPick extends Region {
	name: string;
	city: string;
}

export interface PublicList {
	edition: string;
	/** `slug`: my course, when I've played it */
	courses: { rank: number; name: string; city: string; region: string; slug: string | null }[];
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
