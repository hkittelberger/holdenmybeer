/** What the visitor is looking for, and how it is written in the page's address. */
import { fromRegionKey, regionKey } from './places.ts';

export interface FilterValues {
	q: string;
	/** a `regionKey`: `US-TX`, `FR` */
	place: string;
	architect: string;
	from: number | null;
	to: number | null;
	badge: string;
	/** what the table shows when nothing is filtered; empty: its own choice */
	view: '' | 'top' | 'all';
}

export const NOTHING: FilterValues = {
	q: '',
	place: '',
	architect: '',
	from: null,
	to: null,
	badge: '',
	view: ''
};

const year = (text: string | null): number | null =>
	text && /^(19|20)\d\d$/.test(text) ? Number(text) : null;

/** Anything in the address that makes no sense is left out. */
export function readFilters(params: URLSearchParams): FilterValues {
	const text = (name: string) => (params.get(name) ?? '').slice(0, 100);
	const place = text('place');
	const view = text('view');
	let [from, to] = [year(params.get('from')), year(params.get('to'))];
	if (from && to && from > to) [from, to] = [to, from];
	return {
		q: text('q'),
		place: regionKey(fromRegionKey(place)) === place ? place : '',
		architect: text('architect'),
		from,
		to,
		badge: text('badge'),
		view: view === 'top' || view === 'all' ? view : ''
	};
}

/** `?place=US-TX&from=2019`, or nothing. */
export function writeFilters(values: FilterValues): string {
	const params = new URLSearchParams();
	for (const [name, value] of Object.entries(values))
		if (value && String(value).trim()) params.set(name, String(value));
	return params.size ? `?${params}` : '';
}
