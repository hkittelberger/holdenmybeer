// Draws each state's outline in a 40 by 40 box, for the "By state" board, from
// the map's own data. Run it after changing static/map/v1/us-states.geojson:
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
