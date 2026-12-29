/** What the visitor is looking for, and how it is written in the page's address. */
import { BADGES, badgesOf, isBadge, type BadgeKind } from './badges.ts';
import { nameKey, plain } from './course.ts';
import { fromRegionKey, regionKey, regionName } from './places.ts';
import type { PublicCourse, PublicGolf, PublicPick } from './public.ts';

/** courses on a page of the table */
export const PAGE = 10;

export interface FilterValues {
	q: string;
	/** a `regionKey`: `US-TX`, `FR` */
	place: string;
	architect: string;
	from: number | null;
	to: number | null;
	badge: BadgeKind | '';
	/** what the table shows when nothing is filtered; empty: its own choice */
	view: '' | 'top' | 'all';
	sort: '' | 'oldest';
	/** counted from 1 */
	page: number;
}

export const NOTHING: FilterValues = {
	q: '',
	place: '',
	architect: '',
	from: null,
	to: null,
	badge: '',
	view: '',
	sort: '',
	page: 1
};
/** Everything but how the table is shown. */
export const NO_FILTER = {
	q: '',
	place: '',
	architect: '',
	from: null,
	to: null,
	badge: ''
} as const;

// ── the address ────────────────────────────────────────────────────────────

const year = (text: string | null): number | null =>
	text && /^(19|20)\d\d$/.test(text) ? Number(text) : null;

/** Anything in the address that makes no sense is left out. */
export function readFilters(params: URLSearchParams): FilterValues {
	const text = (name: string) => (params.get(name) ?? '').slice(0, 100);
	const place = text('place');
	const view = text('view');
	const badge = text('badge');
	let [from, to] = [year(params.get('from')), year(params.get('to'))];
	if (from && to && from > to) [from, to] = [to, from];
	return {
		q: text('q'),
		place: regionKey(fromRegionKey(place)) === place ? place : '',
		architect: text('architect'),
		from,
		to,
		badge: isBadge(badge) ? badge : '',
		view: view === 'top' || view === 'all' ? view : '',
		sort: text('sort') === 'oldest' ? 'oldest' : '',
		page: /^[1-9]\d{0,3}$/.test(text('page')) ? Number(text('page')) : 1
	};
}

/** `?place=US-TX&from=2019`, or nothing. */
export function writeFilters(values: FilterValues): string {
	const params = new URLSearchParams();
	for (const [name, value] of Object.entries(values))
		if (value && String(value).trim() && !(name === 'page' && value === 1))
			params.set(name, String(value));
	return params.size ? `?${params}` : '';
}

// ── finding courses ────────────────────────────────────────────────────────

export const isFiltered = (v: FilterValues): boolean =>
	Boolean(v.q.trim() || v.place || v.architect || v.from || v.to || v.badge);

/** A course has to fit every filter, and every word of the search. */
export function fits(c: PublicCourse, v: FilterValues): boolean {
	if (v.place && regionKey(c) !== v.place) return false;
	if (v.architect && !c.architects.includes(v.architect)) return false;
	if ((v.from && c.year < v.from) || (v.to && c.year > v.to)) return false;
	if (v.badge && !badgesOf(c).some((b) => b.kind === v.badge)) return false;
	const words = plain(v.q);
	if (!words) return true;
	const text = plain(
		[c.name, ...c.formerNames, c.city, c.region, regionName(c), ...c.architects].join(' ')
	);
	return words.split(' ').every((w) => text.includes(w));
}

/** By year and month, then by name. A course without a month counts as the start of its year. */
export function byDate(courses: PublicCourse[], oldestFirst: boolean): PublicCourse[] {
	const when = (c: PublicCourse) => c.year * 13 + (c.month ?? 0);
	const way = oldestFirst ? 1 : -1;
	return [...courses].sort((a, b) => way * (when(a) - when(b)) || a.name.localeCompare(b.name));
}

/** Each active filter as a button that removes it. */
export function chipsOf(v: FilterValues): { text: string; without: Partial<FilterValues> }[] {
	const chips: { text: string; without: Partial<FilterValues> }[] = [];
	if (v.q.trim()) chips.push({ text: `“${v.q.trim()}”`, without: { q: '' } });
	if (v.place) chips.push({ text: regionName(fromRegionKey(v.place)), without: { place: '' } });
	if (v.architect) chips.push({ text: v.architect, without: { architect: '' } });
	if (v.from || v.to)
		chips.push({
			text:
				v.from === v.to
					? String(v.from)
					: v.from && v.to
						? `${v.from}–${v.to}`
						: v.from
							? `Since ${v.from}`
							: `Until ${v.to}`,
			without: { from: null, to: null }
		});
	if (v.badge) chips.push({ text: BADGES[v.badge], without: { badge: '' } });
	return chips;
}

export interface Wished extends PublicPick {
	/** on the Top 100; null for my own pick */
	rank: number | null;
}
/** Everything I still want to play, once each: my picks first, then the Top 100. */
export function wished(golf: Pick<PublicGolf, 'picks' | 'top100'>): Wished[] {
	const key = (c: { name: string; region: string; country: string }) =>
		`${regionKey(c)} ${nameKey(c.name)}`;
	const picks = golf.picks.map((p) => ({ ...p, rank: null }));
	const known = new Set(picks.map(key));
	const ranked = (golf.top100?.courses ?? [])
		.filter((c) => !c.slug)
		.map(({ slug: _, ...c }) => ({ ...c, country: 'US' }));
	return [...picks, ...ranked.filter((c) => !known.has(key(c)))];
}
export const wishlistIn = (
	place: string,
	golf: Pick<PublicGolf, 'picks' | 'top100'>
): { name: string; rank: number | null }[] =>
	wished(golf)
		.filter((w) => regionKey(w) === place)
		.map(({ name, rank }) => ({ name, rank }));
