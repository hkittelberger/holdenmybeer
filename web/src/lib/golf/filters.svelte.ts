import {
	NO_FILTER,
	NOTHING,
	isFiltered,
	readFilters,
	writeFilters,
	type FilterValues
} from './filters.ts';

/**
 * The one filter state of /courses: the search bars, the panels, the chart, the
 * boards, the table and the map all read it. The page makes one and hands it
 * down. Never keep one in a module: the server would share it between visitors.
 */
export class Filters {
	values = $state<FilterValues>({ ...NOTHING });
	/** the chosen course's slug. Any filter change lets go of it */
	selected = $state<string | null>(null);

	constructor(params: URLSearchParams) {
		this.read(params);
	}
	read(params: URLSearchParams) {
		this.values = readFilters(params);
		this.selected = null;
	}
	set(change: Partial<FilterValues>) {
		Object.assign(this.values, { page: 1 }, change);
		this.selected = null;
	}
	/** Back to the view that was there before filtering. */
	clear() {
		this.set(NO_FILTER);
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
