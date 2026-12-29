/**
 * The /courses map style for MapLibre GL JS.
 *
 * Flat and self-hosted: no tile server, no API key, no glyphs or sprites.
 * Pins and city names are HTML markers, so they use the site's own fonts.
 *
 * MapLibre can't read CSS variables, `color-mix()` or `oklch()`, so
 * `readMapColors()` asks the browser for the real values first.
 */
import type { StyleSpecification } from 'maplibre-gl';

const NAMES = {
	water: '--color-map-water',
	land: '--color-map-land',
	paper: '--color-paper',
	raised: '--color-raised',
	line: '--color-border-strong',
	playedLine: '--role-second',
	hover: '--color-bunker',
	selected: '--color-copper',
	state1: '--color-state-1',
	state2: '--color-state-2',
	state3: '--color-state-3',
	state4: '--color-state-4'
} as const;

export type MapColors = Record<keyof typeof NAMES, string>;

/** Resolve the palette to plain `rgb()` strings. Browser only. */
export function readMapColors(): MapColors {
	const probe = document.createElement('span');
	probe.hidden = true;
	document.body.append(probe);
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = 1;
	const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
	const out = {} as MapColors;
	for (const key of Object.keys(NAMES) as (keyof typeof NAMES)[]) {
		probe.style.color = `var(${NAMES[key]})`;
		ctx.clearRect(0, 0, 1, 1);
		ctx.fillStyle = getComputedStyle(probe).color;
		ctx.fillRect(0, 0, 1, 1);
		const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
		out[key] = `rgb(${r}, ${g}, ${b})`;
	}
	probe.remove();
	return out;
}

/** Roads and city names appear from this zoom. */
export const DETAIL_ZOOM = 4.2;
/** Past the design's 8 at Holden's wish. The outlines get rough, but close clubs come apart. */
export const MAX_ZOOM = 11;
/** Browsers keep these files for a year (web/_headers): changed data needs a new folder. */
export const MAP_DATA = '/map/v1';

/**
 * Feature state drives everything that changes, on sources `states` and `france`:
 *   n         courses played there (0 or missing = not played)
 *   hover     pointer is over it
 *   selected  it is the active state filter, or its "Not yet played" popup is open
 *
 *   map.setFeatureState({ source: 'states', id: 'TX' }, { n: 117 });
 */
export function buildMapStyle(c: MapColors, data: string): StyleSpecification {
	const n = ['coalesce', ['feature-state', 'n'], 0] as const;
	const on = (key: string) => ['boolean', ['feature-state', key], false] as const;
	const fill = [
		'case',
		on('hover'),
		c.hover,
		['step', n, c.paper, 1, c.state1, 5, c.state2, 10, c.state3, 100, c.state4]
	];
	const line = {
		'line-color': ['case', ['>', n, 0], c.playedLine, c.line],
		'line-width': 0.75
	};
	// its own layer on top, or neighbouring borders cover parts of it
	const selected = {
		'line-color': c.selected,
		'line-width': ['case', on('selected'), 1.8, 0]
	};
	const source = (file: string, promoteId?: string) => ({
		type: 'geojson' as const,
		data: `${data}/${file}.geojson`,
		...(promoteId ? { promoteId } : {})
	});
	return {
		version: 8,
		sources: {
			land: source('land'),
			france: source('france', 'id'),
			states: source('us-states', 'id'),
			lakes: source('lakes'),
			roads: source('roads')
		},
		layers: [
			{ id: 'water', type: 'background', paint: { 'background-color': c.water } },
			{ id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': c.land } },
			{ id: 'france-fill', type: 'fill', source: 'france', paint: { 'fill-color': fill } },
			{ id: 'state-fill', type: 'fill', source: 'states', paint: { 'fill-color': fill } },
			{ id: 'lakes', type: 'fill', source: 'lakes', paint: { 'fill-color': c.water } },
			{
				id: 'roads',
				type: 'line',
				source: 'roads',
				minzoom: DETAIL_ZOOM,
				layout: { 'line-join': 'round' },
				paint: { 'line-color': c.raised, 'line-width': 1.3 }
			},
			{ id: 'france-line', type: 'line', source: 'france', paint: line },
			{
				id: 'state-line',
				type: 'line',
				source: 'states',
				layout: { 'line-join': 'round' },
				paint: line
			},
			{
				id: 'state-selected',
				type: 'line',
				source: 'states',
				layout: { 'line-join': 'round' },
				paint: selected
			}
		]
	} as StyleSpecification;
}

/** Where the map opens, by layout. Centres are [lng, lat]. `course`: at least this close to open one. */
export const VIEWS = {
	desktop: {
		us: { center: [-95.4, 37.7], zoom: 3.63 },
		france: { center: [2.3, 46.6], zoom: 4.74 },
		course: 5.45,
		min: 3.3
	},
	tablet: {
		us: { center: [-95.4, 38], zoom: 3.12 },
		france: { center: [2.3, 46.6], zoom: 4.45 },
		course: 5.19,
		min: 2.8
	},
	phone: {
		us: { center: [-95.9, 37], zoom: 2.16 },
		france: { center: [2.3, 46.6], zoom: 3.88 },
		course: 4.95,
		min: 1.8
	}
} as const;

/** What `us.svg` covers of the flat world: west, north, east, south. From scripts/state-shapes.mjs. */
export const US_BOX = [0.15352, 0.34179, 0.31394, 0.42963] as const;
