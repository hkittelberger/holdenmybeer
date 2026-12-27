/** Which city names fit on the map, biggest city first. They are HTML, so they use the site's fonts. */
export interface City {
	name: string;
	lon: number;
	lat: number;
}
export interface CityLabel {
	name: string;
	x: number;
	y: number;
}

const HEIGHT = 16;
const PIN = 22;
/** from the city to the middle of its name, which goes below */
const DROP = 15;

/** `cities` is in order of size. Skips a name that would touch a pin, another name or the edge. */
export function cityLabels(
	cities: City[],
	project: (c: City) => { x: number; y: number },
	{ clientWidth: w, clientHeight: h }: { clientWidth: number; clientHeight: number },
	pins: { x: number; y: number }[],
	most = w < 780 ? 6 : 12
): CityLabel[] {
	const out: (CityLabel & { half: number })[] = [];
	for (const city of cities) {
		if (out.length === most) break;
		const name = city.name.replace(/\s+/g, ' ');
		const at = project(city);
		const x = at.x;
		const y = at.y + DROP;
		const half = name.length * 3.4 + 4;
		if (x - half < 0 || x + half > w || y < HEIGHT || y > h - HEIGHT) continue;
		if (pins.some((p) => Math.abs(p.x - x) < half + PIN && Math.abs(p.y - y) < HEIGHT / 2 + PIN))
			continue;
		if (out.some((o) => Math.abs(o.x - x) < half + o.half && Math.abs(o.y - y) < HEIGHT)) continue;
		out.push({ name, x, y, half });
	}
	return out;
}
