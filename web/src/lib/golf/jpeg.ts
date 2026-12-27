/** Looking inside JPEG files. The browser cleans a photo with this, the server checks it. */

/** Longest side of a stored photo. */
export const PHOTO_SIDE = 1600;
/** The browser aims for 300 KB; this is where the server says no. */
export const PHOTO_BYTES = 500_000;

interface Part {
	marker: number;
	start: number;
	end: number;
}

/** The parts before the picture itself, or null when it isn't a JPEG. `end` is where the picture starts. */
function readParts(b: Uint8Array): { parts: Part[]; end: number } | null {
	if (b[0] !== 0xff || b[1] !== 0xd8) return null;
	const parts: Part[] = [];
	let i = 2;
	while (i + 4 <= b.length) {
		if (b[i] !== 0xff) return null;
		const marker = b[i + 1];
		if (marker === 0xda) return { parts, end: i };
		const length = (b[i + 2] << 8) | b[i + 3];
		if (length < 2 || i + 2 + length > b.length) return null;
		parts.push({ marker, start: i, end: i + 2 + length });
		i += 2 + length;
	}
	return null;
}

const says = (b: Uint8Array, at: number, text: string) =>
	[...text].every((c, i) => b[at + i] === c.charCodeAt(0));

/** Needed to draw the picture: everything but comments and app data, of which only JFIF and colours. */
const needed = (b: Uint8Array, { marker, start }: Part): boolean =>
	marker === 0xe0
		? says(b, start + 4, 'JFIF')
		: marker === 0xe2
			? says(b, start + 4, 'ICC_PROFILE')
			: !(marker === 0xfe || (marker >= 0xe1 && marker <= 0xef));

/** The same picture without EXIF, XMP and comments. Safari writes EXIF even when it draws a new image. */
export function stripJpeg(b: Uint8Array): Uint8Array<ArrayBuffer> {
	const read = readParts(b);
	if (!read) throw new Error('not a JPEG');
	const keep = [
		b.subarray(0, 2),
		...read.parts.filter((p) => needed(b, p)).map((p) => b.subarray(p.start, p.end)),
		b.subarray(read.end)
	];
	const out = new Uint8Array(keep.reduce((n, k) => n + k.length, 0));
	let at = 0;
	for (const k of keep) {
		out.set(k, at);
		at += k.length;
	}
	return out;
}

/** Why this can't be stored as a photo, or nothing. */
export function jpegProblem(b: Uint8Array): string {
	if (b.length > PHOTO_BYTES) return 'The photo is too large.';
	const read = readParts(b);
	const frame = read?.parts.find((p) => p.marker >= 0xc0 && p.marker <= 0xc2);
	if (!read || !frame) return 'The photo isn’t a JPEG.';
	if (read.parts.some((p) => !needed(b, p))) return 'The photo still has hidden data in it.';
	// something added after the end, as phones do for moving photos
	if (b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9)
		return 'The photo still has hidden data in it.';
	const side = (at: number) => (b[frame.start + at] << 8) | b[frame.start + at + 1];
	const [height, width] = [side(5), side(7)];
	if (!height || !width || Math.max(height, width) > PHOTO_SIDE) return 'The photo is too large.';
	return '';
}
