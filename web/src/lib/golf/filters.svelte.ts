import {
	NO_FILTER,
	NOTHING,
	isFiltered,
	readFilters,
	writeFilters,
	type FilterValues
} from './filters.ts';

/** What is open on the map. One thing at a time. */
export type Opened =
	/** one course */
	| { kind: 'course'; slug: string }
	/** a clubhouse with several courses, by the slug of its first one */
	| { kind: 'site'; slug: string }
	/** a state without courses, and where it was clicked */
	| { kind: 'unplayed'; place: string; lng: number; lat: number }
	/** the wishlist courses at one place */
	| { kind: 'wishlist'; lng: number; lat: number };

/**
 * The one filter state of /courses: the search bars, the panels, the chart, the
 * boards, the table and the map all read it. The page makes one and hands it
 * down. Never keep one in a module: the server would share it between visitors.
 */
export class Filters {
	values = $state<FilterValues>({ ...NOTHING });
	/** the course or state chosen on the map or in the table. Any filter change lets go of it */
	opened = $state<Opened | null>(null);

	/** the wishlist's pins, switched on in the map's key or above the wishlist */
	wishlist = $state(false);

	/** Where the focus goes when it closes. Looked up then, because pins and rows get redrawn. */
	opener: (() => HTMLElement | null | undefined) | null = null;
	/** it was opened from the keyboard, so the focus goes into it */
	byKeyboard = false;

	/** `e`: the click. Without `opener` it keeps the one it has: moving on inside the popup. */
	open(what: Opened, e: MouseEvent, opener = this.opener) {
		this.byKeyboard = e.detail === 0;
		this.opener = opener;
		this.opened = what;
	}
	close() {
		this.opened = null;
		const opener = this.opener;
		this.opener = null;
		return opener;
	}

	constructor(params: URLSearchParams) {
		this.read(params);
	}
	read(params: URLSearchParams) {
		this.values = readFilters(params);
		this.opened = null;
	}
	set(change: Partial<FilterValues>) {
		Object.assign(this.values, { page: 1 }, change);
		this.opened = null;
	}
	/** Back to the view that was there before filtering. */
	clear() {
		this.set(NO_FILTER);
	}

	/** the chosen course's slug */
	get selected(): string | null {
		return this.opened?.kind === 'course' ? this.opened.slug : null;
	}

	/** what goes in the address */
	get search(): string {
		return writeFilters(this.values);
	}
	get active(): boolean {
		return isFiltered(this.values);
	}

	/** the year, when it is just one */
	get year(): number | null {
		return this.values.from === this.values.to ? this.values.from : null;
	}
	// Choosing the chosen one again clears it. They say whether it is on now.
	toggleYear(year: number): boolean {
		const on = this.year !== year;
		this.set({ from: on ? year : null, to: on ? year : null });
		return on;
	}
	togglePlace(place: string): boolean {
		const on = this.values.place !== place;
		this.set({ place: on ? place : '' });
		return on;
	}
	toggleArchitect(architect: string): boolean {
		const on = this.values.architect !== architect;
		this.set({ architect: on ? architect : '' });
		return on;
	}
}
