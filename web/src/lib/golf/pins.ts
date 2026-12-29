/**
 * Which pins the map draws, and which ones join into a group. MapLibre's own
 * clustering can't keep the top 10 apart. Positions are worked out for the
 * whole world at one zoom, so moving the map sideways never regroups anything.
 */
import type { Wished } from './filters.ts';
import { DETAIL_ZOOM, MAX_ZOOM } from './map-style.ts';
import type { PublicCourse } from './public.ts';

export interface Point {
	x: number;
	y: number;
}
/** west, north, east, south */
export type Box = [number, number, number, number];

// ── the flat world: 0 to 1 from west to east and from north to south ───────

export const toWorld = (lng: number, lat: number): Point => ({
	x: (lng + 180) / 360,
	y: 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)
});
export const toLngLat = ({ x, y }: Point): [number, number] => [
	x * 360 - 180,
	(Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) * 360) / Math.PI - 90
];
/** how many pixels wide the world is */
export const worldSize = (zoom: number): number => 512 * 2 ** zoom;

export function boxOf(points: Point[]): Box {
	const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
	return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
/** The zoom that shows all of a box with room around it, and its middle. */
export function fit(box: Box, width: number, height: number): { center: Point; zoom: number } {
	const room = Math.min(
		(width * 0.74) / Math.max(box[2] - box[0], 1e-9),
		(height - (width < 780 ? 170 : 130)) / Math.max(box[3] - box[1], 1e-9)
	);
	return {
		center: { x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2 },
		zoom: Math.min(MAX_ZOOM, Math.log2(room / 512))
	};
}

// ── the pins ───────────────────────────────────────────────────────────────

/** One place on the map. Courses at one clubhouse share it. */
export interface Site extends Point {
	courses: PublicCourse[];
}

export function sitesOf(courses: PublicCourse[]): Site[] {
	const sites = new Map<string, Site>();
	for (const c of courses) {
		const key = `${c.lat},${c.lng}`;
		const site = sites.get(key);
		if (site) site.courses.push(c);
		else sites.set(key, { ...toWorld(c.lng, c.lat), courses: [c] });
	}
	for (const { courses } of sites.values()) courses.sort((a, b) => a.name.localeCompare(b.name));
	// west to east, so the same courses always group the same way
	return [...sites.values()].sort((a, b) => a.x - b.x || a.y - b.y);
}

export interface Pin extends Point {
	/** the slug of its first course */
	key: string;
	kind: 'played' | 'top10' | 'group';
	courses: PublicCourse[];
	/** the best top 10 place in it */
	top: number | null;
	selected: boolean;
	/** pixels across, and how much around it can be clicked */
	size: number;
	hit: number;
}

/** The courses are all at one place, so zooming in would never part them. */
export const isShared = (p: Pin): boolean => p.kind !== 'group' && p.courses.length > 1;

/** "Arcadia Bluffs Golf Club", for its Bluffs and South courses. */
export const siteName = (courses: { name: string }[]): string =>
	courses[0].name.replace(/ \([^)]*\)$/, '');

/** A place on the wishlist. These never group, and lie under the others. */
export interface WishPin extends Point {
	key: string;
	kind: 'wishlist';
	places: Wished[];
	selected: boolean;
	size: number;
	hit: number;
}
/** The ones with a position. `x` and `y` are in the flat world, west to east. */
export function wishSites(list: Wished[]): (Point & Pick<WishPin, 'key' | 'places'>)[] {
	const sites = new Map<string, Point & Pick<WishPin, 'key' | 'places'>>();
	for (const w of list) {
		if (w.lat === null || w.lng === null) continue;
		const key = `wish:${w.lat},${w.lng}`;
		const site = sites.get(key);
		if (site) site.places.push(w);
		else sites.set(key, { ...toWorld(w.lng, w.lat), key, places: [w] });
	}
	return [...sites.values()].sort((a, b) => a.x - b.x);
}

type Draft = Point & { courses: PublicCourse[]; top: number; sites: number; still: boolean };

function group(sites: Draft[], reach: number): Draft[] {
	const out: Draft[] = [];
	for (const s of sites) {
		const g = out.find((o) => Math.hypot(o.x - s.x, o.y - s.y) < reach);
		if (!g) {
			out.push({ ...s });
			continue;
		}
		const [n, m] = [g.courses.length, s.courses.length];
		g.x = (g.x * n + s.x * m) / (n + m);
		g.y = (g.y * n + s.y * m) / (n + m);
		g.courses = [...g.courses, ...s.courses];
		g.top = Math.min(g.top, s.top);
		g.sites++;
	}
	return out;
}

/** `x` and `y` come out in pixels of a world `worldSize(zoom)` wide, west to east. */
export function layoutPins(
	sites: Site[],
	zoom: number,
	phone: boolean,
	/** the chosen course: its pin stays on its own and exactly where it is */
	selected: string | null = null
): Pin[] {
	const world = worldSize(zoom);
	// Some clubs are closer together than a pin is wide, even at the closest zoom.
	// There, nothing groups and they are spread apart, or they could never be opened.
	const closest = zoom > MAX_ZOOM - 0.1;
	const all = sites.map((s): Draft => ({
		x: s.x * world,
		y: s.y * world,
		courses: s.courses,
		top: Math.min(...s.courses.map((c) => c.top10 ?? Infinity)),
		sites: 1,
		still: s.courses.some((c) => c.slug === selected)
	}));
	const loose = all.filter((d) => !d.still);
	const tops = group(
		loose.filter((d) => d.top < Infinity),
		closest ? 0 : phone ? 25 : 21
	);
	const rest = group(
		loose.filter((d) => d.top === Infinity),
		closest ? 0 : zoom > 6.1 ? 14 : phone ? 34 : 40
	);
	const drafts = [...rest, ...tops, ...all.filter((d) => d.still)];

	const size = (d: Draft) =>
		d.sites > 1
			? Math.min(phone ? 34 : 40, 20 + Math.sqrt(d.courses.length) * 2.2)
			: d.top < Infinity
				? 22
				: 11;
	const spread = closest ? (phone ? 26 : 15) : 0;
	const movable = closest
		? [...rest, ...tops]
		: rest.filter((d) => d.sites > 1 || zoom < DETAIL_ZOOM);
	for (let i = 0, moved = true; moved && i < (closest ? 40 : 12); i++) {
		moved = false;
		for (const d of movable)
			for (const other of drafts) {
				if (other === d) continue;
				const need = Math.max((size(d) + size(other)) / 2 + 2, spread);
				const [dx, dy] = [d.x - other.x, d.y - other.y];
				if (Math.abs(dx) >= need || Math.abs(dy) >= need) continue;
				const away = Math.hypot(dx, dy);
				if (away >= need - 0.01) continue;
				d.x += away ? (dx / away) * (need - away) : need;
				d.y += away ? (dy / away) * (need - away) : 0;
				moved = true;
			}
	}

	return drafts
		.map((d): Pin => {
			const across = size(d) + (d.still ? 4 : 0);
			// as far as half way to the next pin, so none covers another
			const next = Math.min(
				...drafts.map((o) => (o === d ? Infinity : Math.hypot(o.x - d.x, o.y - d.y)))
			);
			return {
				key: d.courses[0].slug,
				kind: d.sites > 1 ? 'group' : d.top < Infinity ? 'top10' : 'played',
				x: d.x,
				y: d.y,
				courses: d.courses,
				top: d.top < Infinity ? d.top : null,
				selected: d.still,
				size: across,
				hit: Math.max(across, Math.min(phone ? 44 : 28, next))
			};
		})
		.sort((a, b) => a.x - b.x);
}
