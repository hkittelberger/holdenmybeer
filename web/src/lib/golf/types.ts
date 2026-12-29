/** One golf course found by the lookup, before anything is saved. */
export interface CourseHit {
	osmType: 'node' | 'way' | 'relation';
	osmId: number;
	name: string;
	city: string;
	/** `TX` in the US, the country code elsewhere (`FR`) */
	region: string;
	country: string;
	lat: number;
	lng: number;
	/** west, south, east, north */
	bbox: [number, number, number, number];
}
