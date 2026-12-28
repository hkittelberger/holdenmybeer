<!-- The map. Loads itself when it is nearly on screen. -->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { innerWidth } from 'svelte/reactivity/window';
	import type { GeoJSONSource, Map as MapLibre, MapMouseEvent } from 'maplibre-gl';
	import { cityLabels, type City } from './city-labels';
	import CoursePopup from './CoursePopup.svelte';
	import { wishlistIn } from './filters';
	import type { Filters } from './filters.svelte';
	import { loadMapLibre } from './load-map';
	import MapPin from './MapPin.svelte';
	import {
		DETAIL_ZOOM,
		MAP_DATA,
		MAX_ZOOM,
		VIEWS,
		buildMapStyle,
		readMapColors
	} from './map-style';
	import MapSpace from './MapSpace.svelte';
	import {
		boxOf,
		fit,
		isShared,
		layoutPins,
		siteName,
		sitesOf,
		toLngLat,
		toWorld,
		worldSize,
		type Box,
		type Pin,
		type Point
	} from './pins';
	import { fromRegionKey, regionKey, regionName } from './places';
	import { countBy, type PublicCourse, type PublicGolf } from './public';

	let {
		filters,
		data,
		matches
	}: {
		filters: Filters;
		data: PublicGolf;
		/** the ones that fit the filters: these get a pin */
		matches: PublicCourse[];
	} = $props();

	let box: HTMLDivElement;
	let pinLayer: HTMLDivElement;
	let map = $state.raw<MapLibre>();
	let failed = $state(false);
	let cities = $state.raw<City[]>([]);
	/** what the map shows right now: zoom, middle (in the flat world) and size */
	let view = $state.raw({ zoom: 0, x: 0, y: 0, width: 0, height: 0 });

	const phone = $derived((innerWidth.current ?? 1440) < 780);
	const layout = $derived(
		VIEWS[phone ? 'phone' : (innerWidth.current ?? 1440) < 1180 ? 'tablet' : 'desktop']
	);

	// ── the pins ──
	const zoom = $derived(view.zoom);
	const opened = $derived(filters.opened);
	const chosen = $derived(opened && 'slug' in opened ? opened.slug : null);
	const sites = $derived(sitesOf(matches));
	const laidOut = $derived(map ? layoutPins(sites, zoom, phone, chosen) : []);

	const world = $derived(worldSize(zoom));
	/** from the flat world to the map's own pixels */
	const place = (p: Point): Point => ({
		x: (p.x - view.x) * world + view.width / 2,
		y: (p.y - view.y) * world + view.height / 2
	});
	const pins = $derived(
		laidOut
			.map((pin) => ({ pin, ...place({ x: pin.x / world, y: pin.y / world }) }))
			.filter((p) => p.x > -10 && p.x < view.width + 10 && p.y > -10 && p.y < view.height + 10)
	);
	const labels = $derived(
		zoom < DETAIL_ZOOM
			? []
			: cityLabels(
					cities,
					(c) => place(toWorld(c.lon, c.lat)),
					{ clientWidth: view.width, clientHeight: view.height },
					pins
				)
	);

	/** the pin whose name is shown */
	let tipped = $state<string | null>(null);
	let tipWidth = $state(0);
	const tip = $derived.by(() => {
		const p = pins.find((p) => p.pin.key === tipped);
		if (!p || p.pin.kind === 'group') return null;
		const { courses } = p.pin;
		const half = tipWidth / 2 + 8;
		const up = p.y - p.pin.size / 2 - 9;
		return {
			text: isShared(p.pin) ? `${siteName(courses)}, ${courses.length} courses` : courses[0].name,
			x: Math.max(half, Math.min(view.width - half, p.x)),
			y: up > 30 ? up : p.y + p.pin.size / 2 + 36
		};
	});

	// ── moving ──
	const ease = (t: number) => 1 - (1 - t) ** 3;
	/** `down`: how far under the middle the point ends up, as a part of the height */
	function go(to: { center: Point; zoom: number }, { jump = false, down = 0 } = {}) {
		// MapLibre jumps by itself when the visitor asked for less motion
		map?.easeTo({
			center: toLngLat(to.center),
			zoom: Math.max(layout.min, Math.min(MAX_ZOOM, to.zoom)),
			offset: [0, view.height * down],
			duration: jump ? 0 : 450,
			easing: ease
		});
	}
	const home = (where: 'us' | 'france', jump = false) => {
		const { center, zoom } = layout[where];
		go({ center: toWorld(center[0], center[1]), zoom }, { jump });
	};
	const zoomBy = (by: number) =>
		map?.easeTo({ zoom: map.getZoom() + by, duration: 450, easing: ease });

	type Rings = [number, number][][];
	interface Outline {
		properties: { id: string };
		geometry:
			{ type: 'Polygon'; coordinates: Rings } | { type: 'MultiPolygon'; coordinates: Rings[] };
	}
	/** the outlines' boxes, from the map's own data */
	let stateBoxes: Promise<Map<string, Box>> | undefined;
	async function readBoxes() {
		const { features } = (await map!.getSource<GeoJSONSource>('states')!.getData()) as {
			features: Outline[];
		};
		return new Map(
			features.map(({ properties, geometry }) => {
				const rings =
					geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat();
				// the end of Alaska is across the date line
				const points = rings.flat().map(([lng, lat]) => toWorld(lng > 0 ? lng - 360 : lng, lat));
				return [properties.id, boxOf(points)];
			})
		);
	}
	async function showPlace(key: string, jump = false) {
		const { region, country } = fromRegionKey(key);
		if (country === 'FR') return home('france', jump);
		const found =
			country === 'US'
				? (await (stateBoxes ??= readBoxes())).get(region)
				: boxOf(data.courses.filter((c) => regionKey(c) === key).map((c) => toWorld(c.lng, c.lat)));
		// not closer than 6.24: Rhode Island alone would fill the map
		if (!found || !Number.isFinite(found[0]) || filters.values.place !== key) return;
		const to = fit(found, view.width, view.height);
		go({ ...to, zoom: Math.min(6.24, to.zoom) }, { jump });
	}

	// The state filter moves the map, wherever it was set.
	let shownPlace: string | null = null;
	$effect(() => {
		const key = filters.values.place;
		if (!map || key === shownPlace) return;
		const opening = shownPlace === null; // it opens on the state, without moving there
		shownPlace = key;
		untrack(() => {
			if (key) showPlace(key, opening);
			else if (!opening) home('us');
		});
	});

	// Choosing a course zooms to it, wherever it was chosen.
	$effect(() => {
		if (!map || !chosen) return;
		const c = data.courses.find((c) => c.slug === chosen);
		if (!c) return;
		untrack(() =>
			go(
				{ center: toWorld(c.lng, c.lat), zoom: Math.max(layout.course, view.zoom) },
				{ down: phone ? 0.3 : layout === VIEWS.tablet ? 0.24 : 0.2 }
			)
		);
	});

	function pick(pin: Pin) {
		tipped = null;
		if (pin.kind !== 'group') {
			filters.opened = { kind: isShared(pin) ? 'site' : 'course', slug: pin.key };
			return;
		}
		filters.opened = null;
		const to = fit(boxOf(pin.courses.map((c) => toWorld(c.lng, c.lat))), view.width, view.height);
		lost = pinLayer.contains(document.activeElement) ? pin.courses.map((c) => c.slug) : null;
		go({ ...to, zoom: Math.max(view.zoom + 0.85, to.zoom) });
	}
	/** A group is gone once it is opened. The keyboard goes on from one of its courses. */
	let lost: string[] | null = null;
	function findFocus() {
		if (!lost) return;
		const next = pins.find((p) => p.pin.courses.some((c) => lost!.includes(c.slug)));
		lost = null;
		pinLayer
			.querySelector<HTMLElement>(`[data-pin="${next?.pin.key}"]`)
			?.focus({ preventScroll: true });
	}

	// ── the states ──
	const counts = $derived(countBy(data.courses));
	const countOf = (key: string) => counts.find((p) => regionKey(p) === key)?.count ?? 0;
	const sourceOf = (key: string) =>
		key === 'FR'
			? { source: 'france', id: 'FR' }
			: key.startsWith('US-')
				? { source: 'states', id: key.slice(3) }
				: null;
	const mark = (key: string, state: Record<string, unknown>) => {
		const at = sourceOf(key);
		if (at) map?.setFeatureState(at, state);
	};

	// Always every course, whatever the filters say.
	$effect(() => {
		for (const p of counts) mark(regionKey(p), { n: p.count });
	});
	const outlined = $derived(opened?.kind === 'unplayed' ? opened.place : filters.values.place);
	$effect(() => {
		const key = outlined;
		if (!map || !key) return;
		mark(key, { selected: true });
		return () => mark(key, { selected: false });
	});

	let hovered = $state('');
	$effect(() => {
		const key = hovered;
		if (!map) return;
		const n = countOf(key);
		map.getCanvas().style.cursor = key ? 'pointer' : '';
		map.getCanvas().title = key
			? `${regionName(fromRegionKey(key))}, ${n ? `${n} ${n === 1 ? 'course' : 'courses'}` : 'not yet played'}`
			: '';
		// the chosen one has its outline, and keeps the colour that says how many
		if (!key || key === outlined) return;
		mark(key, { hover: true });
		return () => mark(key, { hover: false });
	});

	/** The state or France under the pointer. Pins and buttons on top don't count. */
	function under(e: MapMouseEvent): string {
		if (!map || e.originalEvent.target !== map.getCanvas()) return '';
		const [found] = map.queryRenderedFeatures(e.point, { layers: ['state-fill', 'france-fill'] });
		if (!found) return '';
		return found.source === 'france' ? 'FR' : `US-${found.properties.id}`;
	}
	function clickState(e: MapMouseEvent) {
		const key = under(e);
		if (!key) return;
		if (!countOf(key)) {
			hovered = ''; // the popup opens under the pointer
			filters.opened = { kind: 'unplayed', place: key, lng: e.lngLat.lng, lat: e.lngLat.lat };
		} else if (filters.values.place === key) {
			filters.opened = null;
			showPlace(key); // it may have been moved away
		} else filters.set({ place: key });
	}

	onMount(() => {
		let gone = false;
		let made: MapLibre | undefined;

		async function start() {
			const [lib, names] = await Promise.all([
				loadMapLibre(),
				fetch(`${MAP_DATA}/cities.json`).then((r) => r.json() as Promise<City[]>)
			]);
			if (gone) return;
			const m = (made = new lib.Map({
				container: box,
				style: buildMapStyle(readMapColors(), MAP_DATA),
				center: [...layout.us.center],
				zoom: layout.us.zoom,
				minZoom: layout.min,
				maxZoom: MAX_ZOOM,
				renderWorldCopies: false,
				attributionControl: false,
				// the wheel and one finger scroll the page; two fingers move the map
				cooperativeGestures: true,
				clickTolerance: 5,
				doubleClickZoom: false,
				boxZoom: false,
				keyboard: false,
				dragRotate: false,
				pitchWithRotate: false,
				touchPitch: false
			}));
			m.touchZoomRotate.disableRotation();
			// The pins are the tab stops. The states are in the filter instead.
			m.getCanvas().tabIndex = -1;
			m.getCanvas().setAttribute(
				'aria-label',
				'Map of courses played. Every course is also in the list below.'
			);
			// inside MapLibre's own box, so a drag that starts on a pin moves the map
			m.getCanvasContainer().append(pinLayer);
			const look = () => {
				const { lng, lat } = m.getCenter();
				view = {
					zoom: m.getZoom(),
					...toWorld(lng, lat),
					width: box.clientWidth,
					height: box.clientHeight
				};
			};
			look();
			m.on('move', look);
			m.on('resize', () => {
				m.setMinZoom(layout.min);
				look();
			});
			m.on('moveend', findFocus);
			// a tap sends a mouse move too, and the colour would stay
			if (matchMedia('(hover: hover)').matches) m.on('mousemove', (e) => (hovered = under(e)));
			m.on('mouseout', () => (hovered = ''));
			m.on('click', clickState);
			await m.once('load');
			if (gone) return;
			cities = names;
			map = m;
		}

		const near = new IntersectionObserver(
			(seen) => {
				if (!seen.some((s) => s.isIntersecting)) return;
				near.disconnect();
				start().catch((e) => {
					console.error('map failed', e);
					failed = !gone;
				});
			},
			{ rootMargin: '600px 0px' }
		);
		near.observe(box);
		return () => {
			gone = true;
			near.disconnect();
			made?.remove();
		};
	});

	const button =
		'font-mono text-ink hover:text-copper focus-visible:-outline-offset-2 transition-colors duration-150';
	const inFrance = $derived(toLngLat(view)[0] > -30);
	const goHome = (where: 'us' | 'france') => {
		filters.opened = null;
		home(where);
	};
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape' && opened?.kind === 'unplayed') filters.opened = null;
	}}
/>

<MapSpace
	text={map ? '' : failed ? 'The map didn’t load' : 'Loading the map'}
	most={Math.max(0, ...counts.filter((p) => p.count < 100).map((p) => p.count))}
	top10={data.courses.some((c) => c.top10)}
>
	{#if map}
		<div
			role="group"
			aria-label="Go to"
			class="absolute top-4 left-4 z-[5] flex divide-x divide-border-strong overflow-hidden rounded-sm border border-border-strong bg-raised max-[780px]:top-3 max-[780px]:left-3"
		>
			{#each [{ where: 'us', text: 'United States' }, { where: 'france', text: 'France' }] as const as v (v.where)}
				{#if v.where === 'us' || countOf('FR')}
					{@const on = inFrance === (v.where === 'france')}
					<button
						type="button"
						aria-pressed={on}
						onclick={() => goHome(v.where)}
						class="{button} u-caps min-h-8 px-3 text-[11px] tracking-[0.06em] whitespace-nowrap max-[780px]:min-h-11 max-[780px]:px-3.5 {on
							? 'bg-copper text-copper-text! focus-visible:outline-ink'
							: 'text-ink-muted'}">{v.text}</button
					>
				{/if}
			{/each}
		</div>
		<div
			class="absolute top-4 right-4 z-[5] flex flex-col divide-y divide-border-strong rounded-sm border border-border-strong bg-raised max-[780px]:top-3 max-[780px]:right-3"
		>
			{#each [{ by: 0.68, name: 'Zoom in', sign: '+' }, { by: -0.68, name: 'Zoom out', sign: '−' }] as z (z.name)}
				<button
					type="button"
					aria-label={z.name}
					onclick={() => zoomBy(z.by)}
					class="{button} size-8 text-[18px] leading-none max-[780px]:size-11">{z.sign}</button
				>
			{/each}
		</div>
	{/if}
	<!-- MapLibre adds its own class to the box, which a changing `class` would wipe -->
	<div class={['map absolute inset-0 isolate', !map && 'invisible']}>
		<div bind:this={box} class="size-full"></div>
	</div>
	<!-- the font again, because MapLibre sets its own -->
	<div
		bind:this={pinLayer}
		class="pointer-events-none absolute inset-0 overflow-hidden font-sans text-ink"
	>
		{#each labels as l (l.name)}
			<span
				aria-hidden="true"
				class="absolute -translate-1/2 text-[12px] font-medium whitespace-nowrap [-webkit-text-stroke:3px_var(--color-paper)] [paint-order:stroke]"
				style="left:{l.x}px;top:{l.y}px">{l.name}</span
			>
		{/each}
		{#each pins as p (p.pin.key)}
			<MapPin
				pin={p.pin}
				x={p.x}
				y={p.y}
				onpick={() => pick(p.pin)}
				ontip={(on) => {
					if (on) tipped = p.pin.key;
					else if (tipped === p.pin.key) tipped = null;
				}}
			/>
		{/each}
		{#if tip}
			<!-- the pin's own label says the same -->
			<span
				aria-hidden="true"
				bind:offsetWidth={tipWidth}
				class="absolute z-[8] -translate-x-1/2 -translate-y-full rounded-sm bg-ink px-2 py-[5px] text-[13px] leading-[17px] whitespace-nowrap text-raised"
				style="left:{tip.x}px;top:{tip.y}px">{tip.text}</span
			>
		{/if}
	</div>
	{#if map && opened?.kind === 'unplayed'}
		<CoursePopup
			place={opened.place}
			wishlist={wishlistIn(opened.place, data)}
			at={place(toWorld(opened.lng, opened.lat))}
			width={view.width}
			height={view.height}
			onclose={() => (filters.opened = null)}
		/>
	{/if}
</MapSpace>

<style>
	/* "Use two fingers to move the map", in the site's colours */
	.map :global(.maplibregl-cooperative-gesture-screen) {
		background: rgb(from var(--color-ink) r g b / 0.72);
		color: var(--color-raised);
		font: 500 15px/1.4 var(--font-sans);
	}
	/* With a mouse it would flash by every time the page is scrolled past the map. */
	@media (hover: hover) and (pointer: fine) {
		.map :global(.maplibregl-cooperative-gesture-screen) {
			display: none;
		}
	}
</style>
