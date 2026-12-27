<script lang="ts">
	import { onMount } from 'svelte';
	import type { Map as MapLibre } from 'maplibre-gl';
	import { cityLabels, type City, type CityLabel } from '$lib/golf/city-labels';

	/** View only. The pin is always the middle, so only the map underneath moves. */
	let { lat, lng }: { lat: number; lng: number } = $props();

	let box: HTMLDivElement;
	let map = $state.raw<MapLibre>();
	let labels = $state<CityLabel[]>([]);
	let failed = $state(false);

	onMount(() => {
		let gone = false;
		let made: MapLibre | undefined;
		(async () => {
			const [{ Map, setWorkerUrl }, worker, style, cities] = await Promise.all([
				import('maplibre-gl'),
				import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'),
				import('$lib/golf/map-style'),
				fetch('/map/cities.json').then((r) => r.json() as Promise<City[]>),
				import('maplibre-gl/dist/maplibre-gl.css')
			]);
			if (gone) return;
			setWorkerUrl(worker.default);
			made = new Map({
				container: box,
				style: style.buildMapStyle(style.readMapColors(), '/map'),
				center: [lng, lat],
				zoom: 5.8,
				minZoom: 2,
				maxZoom: style.MAX_ZOOM,
				interactive: false,
				attributionControl: false
			});
			const draw = () => {
				const pin = { x: box.clientWidth / 2, y: box.clientHeight / 2 };
				labels =
					made!.getZoom() < style.DETAIL_ZOOM
						? []
						: cityLabels(cities, (c) => made!.project([c.lon, c.lat]), box, [pin]);
			};
			made.on('move', draw);
			made.on('resize', draw);
			draw();
			map = made;
		})().catch((e) => {
			console.error('map failed', e);
			failed = !gone;
		});
		return () => {
			gone = true;
			made?.remove();
		};
	});

	$effect(() => {
		map?.jumpTo({ center: [lng, lat] });
	});

	const zoomButton =
		'block size-8 font-mono text-[18px] leading-none hover:text-copper focus-visible:-outline-offset-2 max-[780px]:size-11';
</script>

<div
	class="relative h-[280px] overflow-hidden rounded-sm bg-map-water max-[780px]:h-[250px]"
	role="img"
	aria-label="Map with the pin at {lat.toFixed(4)}, {lng.toFixed(4)}"
>
	<div bind:this={box} class="absolute! inset-0"></div>
	{#each labels as l (l.name)}
		<span
			aria-hidden="true"
			class="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 text-[12px] font-medium whitespace-nowrap [-webkit-text-stroke:3px_var(--color-paper)] [paint-order:stroke]"
			style="left:{l.x}px;top:{l.y}px">{l.name}</span
		>
	{/each}
	{#if failed}
		<p class="absolute inset-x-0 bottom-4 text-center text-[13px] text-ink-muted">
			The map didn’t load. The pin still saves.
		</p>
	{/if}
	<span
		aria-hidden="true"
		class="absolute top-1/2 left-1/2 grid size-11 -translate-1/2 place-items-center rounded-full bg-copper/18"
	>
		<span
			class="size-[18px] rounded-full bg-copper shadow-[0_0_0_2.5px_var(--color-raised),0_3px_8px_rgb(from_var(--color-shade)_r_g_b_/_.35)]"
		></span>
	</span>
</div>
{#if map}
	<!-- beside the picture, not in it: a picture's contents aren't read out -->
	<div
		class="absolute top-2.5 right-2.5 divide-y divide-border-strong rounded-sm border border-border-strong bg-raised"
	>
		<button
			type="button"
			aria-label="Zoom in"
			class={zoomButton}
			onclick={() => map?.easeTo({ zoom: map.getZoom() + 0.68, duration: 450 })}>+</button
		>
		<button
			type="button"
			aria-label="Zoom out"
			class={zoomButton}
			onclick={() => map?.easeTo({ zoom: map.getZoom() - 0.68, duration: 450 })}>−</button
		>
	</div>
{/if}
