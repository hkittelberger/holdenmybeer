// Draws each state's outline in a 40 by 40 box, for the "By state" board, and the
// whole country's for the map while it loads, from the map's own data. Run it after changing static/map/v1/us-states.geojson:
//
//   node scripts/state-shapes.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const web = join(import.meta.dirname, '..');
const { features } = JSON.parse(readFileSync(join(web, 'static/map/v1/us-states.geojson'), 'utf8'));
const SIZE = 40;

const shapes = features.map(({ properties, geometry }) => {
	const rings = geometry.coordinates.map((polygon) =>
		// the end of Alaska is across the date line
		polygon[0].map(([lng, lat]) => [lng > 0 ? lng - 360 : lng, -lat])
	);
	const box = (points) => {
		const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
		return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
	};
	const [x0, y0, x1, y1] = box(rings.flat());
	const squeeze = Math.cos((((y0 + y1) / 2) * Math.PI) / 180);
	const [w, h] = [(x1 - x0) * squeeze, y1 - y0];
	const k = (SIZE - 2) / Math.max(w, h);
	const d = rings
		.map((ring) => {
			const out = [];
			for (const [x, y] of ring) {
				const p = [(x - x0) * squeeze * k, (y - y0) * k];
				const last = out.at(-1);
				if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.5) out.push(p);
			}
			return out;
		})
		.filter((ring) => {
			const [a, b, c, e] = box(ring);
			return ring.length > 2 && Math.max(c - a, e - b) > 1.2;
		})
		.map((ring) => {
			const at = ([x, y]) =>
				[x + (SIZE - w * k) / 2, y + (SIZE - h * k) / 2].map((v) => +v.toFixed(1)).join(' ');
			return `M${ring.map(at).join('L')}Z`;
		})
		.join('');
	return `\t${properties.id}: '${d}'`;
});
writeFileSync(
	join(web, 'src/lib/server/state-shapes.ts'),
	`// Made by scripts/state-shapes.mjs from the map's data. Don't edit by hand.\n// prettier-ignore\nexport const STATE_SHAPES: Record<string, string> = {\n${shapes.join(',\n')}\n};\n`
);

// The country: every border that only one state has, joined up.
const world = ([lng, lat]) => [
	(lng + 180) / 360,
	0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)
];
const borders = new Map();
for (const { properties, geometry } of features) {
	if (['AK', 'HI'].includes(properties.id)) continue;
	for (const [ring] of geometry.coordinates)
		for (let i = 1; i < ring.length; i++) {
			const [a, b] = [String(ring[i - 1]), String(ring[i])];
			if (a === b) continue;
			if (!borders.delete(`${b} ${a}`)) borders.set(`${a} ${b}`, [a, b]);
		}
}
const next = Map.groupBy(borders.values(), ([a]) => a);
const rings = [];
for (const [start] of borders.values()) {
	const ring = [];
	for (let at = start; next.get(at)?.length; at = next.get(at).pop()[1])
		ring.push(world(at.split(',').map(Number)));
	if (ring.length > 2) rings.push(ring);
}
const all = rings.flat();
const [west, east] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))];
const [north, south] = [Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))];
const k = 2000 / (east - west);
const path = rings
	.map((ring) => {
		const out = [];
		for (const [x, y] of ring) {
			const p = [(x - west) * k, (y - north) * k].map(Math.round);
			if (!out.length || Math.hypot(p[0] - out.at(-1)[0], p[1] - out.at(-1)[1]) > 4) out.push(p);
		}
		return out;
	})
	.filter((ring) => ring.length > 3)
	.map((ring) => `M${ring.map((p) => p.join(' ')).join('L')}Z`)
	.join('');
writeFileSync(
	join(web, 'static/map/v1/us.svg'),
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2000 ${Math.round((south - north) * k)}" preserveAspectRatio="none"><path d="${path}"/></svg>\n`
);
console.log(
	'US_BOX in map-style.ts:',
	[west, north, east, south].map((v) => +v.toFixed(5))
);
