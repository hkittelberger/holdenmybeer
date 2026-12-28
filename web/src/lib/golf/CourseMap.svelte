<!-- The map. Loads itself when it is nearly on screen. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { Map as MapLibre } from 'maplibre-gl';
	import { loadMapLibre } from './load-map';
	import MapSpace from './MapSpace.svelte';
	import { MAP_DATA, MAX_ZOOM, VIEWS, buildMapStyle, readMapColors } from './map-style';
	import { countBy, type PublicCourse } from './public';

	let {
		courses,
		matches
	}: {
		courses: PublicCourse[];
		/** the ones that fit the filters: these get a pin */
		matches: PublicCourse[];
	} = $props();

	let box: HTMLDivElement;
	let pinLayer: HTMLDivElement;
	let map = $state.raw<MapLibre>();
	let failed = $state(false);
	/** goes up when the map moves, so the pins are placed again */
	let moved = $state(0);

	const pins = $derived.by(() => {
		void moved;
		if (!map) return [];
		return matches.map((c) => ({ slug: c.slug, ...map!.project([c.lng, c.lat]) }));
	});

	onMount(() => {
		let gone = false;
		let made: MapLibre | undefined;

		async function start() {
			const lib = await loadMapLibre();
			if (gone) return;
			const view = VIEWS[innerWidth < 780 ? 'phone' : innerWidth < 1180 ? 'tablet' : 'desktop'];
			made = new lib.Map({
				container: box,
				style: buildMapStyle(readMapColors(), MAP_DATA),
				...view.us,
				center: [...view.us.center],
				minZoom: view.min,
				maxZoom: MAX_ZOOM,
				attributionControl: false,
				// the wheel and one finger scroll the page; two fingers move the map
				cooperativeGestures: true,
				dragRotate: false,
				pitchWithRotate: false,
				touchPitch: false
			});
			made.touchZoomRotate.disableRotation();
			made.keyboard.disableRotation();
			// inside MapLibre's own box, so a drag that starts on a pin moves the map
			made.getCanvasContainer().append(pinLayer);
			made.on('move', () => moved++);
			made.on('resize', () => moved++);
			await made.once('load');
			if (!gone) map = made;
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

	// Always every course, whatever the filters say.
	$effect(() => {
		for (const { region, country, count } of countBy(courses))
			if (country === 'US') map?.setFeatureState({ source: 'states', id: region }, { n: count });
			else if (country === 'FR') map?.setFeatureState({ source: 'france', id: 'FR' }, { n: count });
	});
</script>

<MapSpace text={map ? '' : failed ? 'The map didn’t load' : 'Loading the map'}>
	<!-- MapLibre adds its own class to the box, which a changing `class` would wipe -->
	<div class={['absolute inset-0', !map && 'invisible']}>
		<div bind:this={box} class="size-full"></div>
	</div>
	<div bind:this={pinLayer} class="pointer-events-none absolute inset-0 overflow-hidden">
		{#each pins as p (p.slug)}
			<span
				class="absolute top-0 left-0 -mt-[5.5px] -ml-[5.5px] size-[11px] rounded-full bg-ink shadow-[0_0_0_1.5px_var(--color-raised)]"
				style="transform:translate({p.x}px,{p.y}px)"
			></span>
		{/each}
	</div>
</MapSpace>
