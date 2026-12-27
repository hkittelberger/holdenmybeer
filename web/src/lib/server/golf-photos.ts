/**
 * The pictures in the R2 bucket: my photos, and aerial views from the USGS.
 * Every upload gets a new key, so a picture can be cached forever.
 */
import type { Pool, PoolClient } from '@neondatabase/serverless';
import { jpegProblem } from '../golf/jpeg.ts';
import { CourseError, CourseGone } from './golf-courses.ts';

/** The part of R2 this uses. */
export interface PhotoBucket {
	get(key: string): Promise<{ body: ReadableStream; httpEtag: string } | null>;
	put(
		key: string,
		value: Uint8Array,
		options: { httpMetadata: { contentType: string } }
	): Promise<unknown>;
	delete(keys: string[]): Promise<void>;
}

export const isPhotoKey = (key: string) => /^(photo|aerial)-[0-9a-f-]{36}\.jpg$/.test(key);

async function store(bucket: PhotoBucket, kind: 'photo' | 'aerial', bytes: Uint8Array) {
	const key = `${kind}-${crypto.randomUUID()}.jpg`;
	await bucket.put(key, bytes, { httpMetadata: { contentType: 'image/jpeg' } });
	return key;
}

/** A file left behind does no harm, so this never fails a save. */
export async function discard(bucket: PhotoBucket | undefined, keys: (string | null)[]) {
	const gone = keys.filter((k) => k !== null);
	if (!gone.length) return;
	try {
		if (!bucket) throw new Error('no bucket');
		await bucket.delete(gone);
	} catch (e) {
		console.error('left behind in the photo bucket', gone, e);
	}
}

/** Stores a photo, then saves with its key. If the save fails, the file goes again. */
export async function withPhoto<T>(
	bucket: PhotoBucket | undefined,
	file: Blob | null,
	save: (key: string | null) => Promise<T>
): Promise<T> {
	if (!file) return save(null);
	const bytes = new Uint8Array(await file.arrayBuffer());
	const problem = jpegProblem(bytes);
	if (problem) throw new CourseError(problem);
	let key: string;
	try {
		if (!bucket) throw new Error('no bucket');
		key = await store(bucket, 'photo', bytes);
	} catch (e) {
		console.error('photo upload failed', e);
		throw new CourseError('The photo couldn’t be stored. Try again, or save without it.');
	}
	try {
		return await save(key);
	} catch (e) {
		await discard(bucket, [key]);
		throw e;
	}
}

// ── aerial views ───────────────────────────────────────────────────────────

const USGS =
	'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export';
/** Three times the popup's picture. */
const WIDTH = 816;
const HEIGHT = 360;
const DEGREE = 111_320; // metres of latitude

/**
 * The area to show: west, south, east, north. All of the outline with a little
 * room, in the picture's shape. Without a usable outline, 1.5 km around the pin.
 */
export function aerialFrame(at: { lat: number; lng: number; bbox: number[] | null }): number[] {
	let { lat, lng } = at;
	let width = 1500;
	if (at.bbox) {
		const [west, south, east, north] = at.bbox;
		const middle = (south + north) / 2;
		const wide = (east - west) * DEGREE * Math.cos((middle * Math.PI) / 180);
		const tall = (north - south) * DEGREE;
		// a few outlines are only a point on the map
		if (Math.max(wide, tall) >= 200) {
			lat = middle;
			lng = (west + east) / 2;
			width = Math.max(wide, (tall * WIDTH) / HEIGHT) * 1.06;
		}
	}
	const x = width / 2 / (DEGREE * Math.cos((lat * Math.PI) / 180));
	const y = (width * HEIGHT) / WIDTH / 2 / DEGREE;
	return [lng - x, lat - y, lng + x, lat + y].map((n) => Number(n.toFixed(6)));
}

/** The message is for the curator. */
export class AerialError extends Error {}

async function fetchAerial(frame: number[]): Promise<Uint8Array> {
	const params = new URLSearchParams({
		bbox: frame.join(','),
		bboxSR: '4326',
		imageSR: '3857',
		size: `${WIDTH},${HEIGHT}`,
		format: 'jpg',
		f: 'image'
	});
	let bytes: Uint8Array;
	try {
		const res = await fetch(`${USGS}?${params}`, { signal: AbortSignal.timeout(20_000) });
		// its errors come as JSON, with status 200
		if (!res.ok || !res.headers.get('content-type')?.startsWith('image/jpeg'))
			throw new Error(`status ${res.status}, ${res.headers.get('content-type')}`);
		bytes = new Uint8Array(await res.arrayBuffer());
	} catch (e) {
		console.error('aerial failed', e);
		throw new AerialError('The aerial service isn’t answering. Try again in a minute.');
	}
	// one flat colour: nothing photographed there
	if (bytes.length < 6000) throw new AerialError('There is no aerial picture of this place.');
	if (jpegProblem(bytes)) throw new AerialError('The aerial service sent something else.');
	return bytes;
}

/** Fetches, stores and saves a course's aerial view, replacing the old one. */
export async function refreshAerial(
	db: Pool | PoolClient,
	bucket: PhotoBucket | undefined,
	id: number
): Promise<string> {
	const { rows } = await db.query<{
		country: string;
		lat: number;
		lng: number;
		bbox: number[] | null;
		old: string | null;
	}>(`select country, lat, lng, bbox, aerial_key as old from golf_courses where id = $1`, [id]);
	const course = rows[0];
	if (!course) throw new CourseGone();
	if (course.country !== 'US') throw new AerialError('Aerial views only cover the US.');
	const bytes = await fetchAerial(aerialFrame(course));
	let key: string;
	try {
		if (!bucket) throw new Error('no bucket');
		key = await store(bucket, 'aerial', bytes);
	} catch (e) {
		console.error('aerial upload failed', e);
		throw new AerialError('The aerial view couldn’t be stored. Try again in a minute.');
	}
	try {
		// only if the course is still where it was, and nobody else was faster
		const saved = await db.query(
			`update golf_courses set aerial_key = $2
			 where id = $1 and lat = $3 and lng = $4 and aerial_key is not distinct from $5`,
			[id, key, course.lat, course.lng, course.old]
		);
		if (!saved.rowCount) throw new AerialError('The course changed meanwhile. Try again.');
	} catch (e) {
		await discard(bucket, [key]);
		throw e;
	}
	await discard(bucket, [course.old]);
	return key;
}
