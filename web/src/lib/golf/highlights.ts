/** The top 10, the milestones and my own wishlist. */
import type { Region } from './places.ts';

export const TOP = 10;
/** A course for each place, null for an empty one. */
export type TopTen = (number | null)[];

/** The numbers marked on the hole. */
export const MILESTONES = [1, 50, 100, 200];
/** [number, course] */
export type Milestones = [number, number][];

/** The year I played my `n`th course, from the year of every course. */
export const yearOf = (n: number, years: number[]): number | undefined =>
	[...years].sort((a, b) => a - b)[n - 1];

export interface NewPick extends Region {
	name: string;
	city: string;
	lat: number;
	lng: number;
}
export interface Pick extends NewPick {
	id: number;
	/** higher ones were added later, and come first */
	position: number;
}
