// Saves 101 evenly spaced points along the dashed line of each hole drawing, so
// the server can place the ball without a browser. Run it after changing a drawing:
//
//   node scripts/hole-points.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const golf = join(import.meta.dirname, '../src/lib/golf');

/** The line's `d`, as it is in the drawing. */
export const lineOf = (file) =>
	readFileSync(join(golf, file), 'utf8').match(/const line =\s*'([^']+)'/)[1];

/** [x, y, length so far] in tiny steps along a path made of M and C. */
export function trace(d, steps = 200) {
	const n = d.match(/-?\d*\.?\d+/g).map(Number);
	let [x, y] = n;
	let length = 0;
	const out = [[x, y, 0]];
	for (let i = 2; i + 5 < n.length; i += 6) {
		const [x0, y0] = [x, y];
		const [x1, y1, x2, y2, x3, y3] = n.slice(i, i + 6);
		for (let s = 1; s <= steps; s++) {
			const t = s / steps;
			const u = 1 - t;
			const at = (a, b, c, e) => u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * e;
			const [nx, ny] = [at(x0, x1, x2, x3), at(y0, y1, y2, y3)];
			length += Math.hypot(nx - x, ny - y);
			[x, y] = [nx, ny];
			out.push([x, y, length]);
		}
	}
	return out;
}

/** The same as `path.getPointAtLength(path.getTotalLength() * share)`. */
export function along(traced, share) {
	const want = traced.at(-1)[2] * share;
	const i = Math.max(
		1,
		traced.findIndex((p) => p[2] >= want - 1e-9)
	);
	const [a, b] = [traced[i - 1], traced[i]];
	const t = (want - a[2]) / (b[2] - a[2] || 1);
	return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

if (process.argv[1] === import.meta.filename) {
	const points = (file) => {
		const traced = trace(lineOf(file));
		return Array.from({ length: 101 }, (_, i) =>
			along(traced, i / 100).map((v) => Math.round(v * 10) / 10)
		);
	};
	writeFileSync(
		join(golf, 'hole-points.ts'),
		`// Made by scripts/hole-points.mjs from the two hole drawings. Don't edit by hand.\n// prettier-ignore\nexport const DESKTOP: [number, number][] = ${JSON.stringify(points('HoleDesktop.svelte'))};\n// prettier-ignore\nexport const PHONE: [number, number][] = ${JSON.stringify(points('HolePhone.svelte'))};\n`
	);
}
