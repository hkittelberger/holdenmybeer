import { NOTHING, readFilters, writeFilters, type FilterValues } from './filters.ts';

/**
 * The one filter state of /courses: the search bars, the panels, the chart, the
 * boards, the table and the map all read it. The page makes one and hands it
 * down. Never keep one in a module: the server would share it between visitors.
 */
export class Filters {
	values = $state<FilterValues>({ ...NOTHING });

	constructor(params: URLSearchParams) {
		this.read(params);
	}
	read(params: URLSearchParams) {
		this.values = readFilters(params);
	}
	set(change: Partial<FilterValues>) {
		Object.assign(this.values, change);
	}

	/** what goes in the address */
	get search(): string {
		return writeFilters(this.values);
	}

	/** the year, when it is just one */
	get year(): number | null {
		return this.values.from === this.values.to ? this.values.from : null;
	}
	// choosing the chosen one again clears it
	toggleYear(year: number) {
		const next = this.year === year ? null : year;
		this.set({ from: next, to: next });
	}
	togglePlace(place: string) {
		this.set({ place: this.values.place === place ? '' : place });
	}
	toggleArchitect(architect: string) {
		this.set({ architect: this.values.architect === architect ? '' : architect });
	}
}
