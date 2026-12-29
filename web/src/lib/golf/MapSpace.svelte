<!-- The map's place, at its final size from the start, with the key and the credit. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import MapKey from './MapKey.svelte';
	import { MAP_DATA, US_BOX, VIEWS } from './map-style';
	import { toWorld, worldSize } from './pins';

	let {
		loading = true,
		most,
		top10 = false,
		wishlist = $bindable(false),
		children
	}: {
		loading?: boolean;
		/** for the key: the most courses in a state under 100, and if there is a top 10 */
		most?: number;
		top10?: boolean;
		/** the wishlist's pins are shown */
		wishlist?: boolean;
		children?: Snippet;
	} = $props();

	/** where the country will be, so the map takes over in place */
	const country = (view: keyof typeof VIEWS) => {
		const { center, zoom } = VIEWS[view].us;
		const middle = toWorld(center[0], center[1]);
		const size = worldSize(zoom);
		const [west, north, east, south] = US_BOX;
		const px = (n: number) => `${(n * size).toFixed(1)}px`;
		return `left:calc(50% + ${px(west - middle.x)});top:calc(50% + ${px(north - middle.y)});width:${px(east - west)};height:${px(south - north)};mask:url(${MAP_DATA}/us.svg) 0 0/100% 100% no-repeat`;
	};
	const shapes = [
		{ style: country('phone'), on: 'min-[780px]:hidden' },
		{ style: country('tablet'), on: 'max-[780px]:hidden min-[1180px]:hidden' },
		{ style: country('desktop'), on: 'max-[1180px]:hidden' }
	];
</script>

<div class="relative isolate">
	<div
		class="mat relative grid h-[500px] place-items-center overflow-hidden rounded-[3px] bg-map-water max-[780px]:-mx-[22px] max-[780px]:rounded-none min-[780px]:h-[540px] min-[1180px]:h-[640px]"
	>
		{#if loading}
			{#each shapes as s (s.on)}
				<div aria-hidden="true" class="absolute bg-map-land {s.on} country" style={s.style}></div>
			{/each}
			<p
				role="status"
				class="u-caps relative rounded-[3px] border border-border bg-raised px-3.5 py-2.5 font-mono text-[12px] leading-4 tracking-[0.08em] text-ink-muted"
			>
				Loading the map
			</p>
		{/if}
		{@render children?.()}
	</div>
	<!-- on the map when there is room; under it, it keeps its place while loading -->
	<div class={loading ? 'min-[1180px]:hidden' : ''}>
		<MapKey {most} {top10} bind:wishlist />
	</div>
</div>
<p class="mt-2 text-right font-mono text-[11px] text-ink-muted">
	<a
		href="https://www.openstreetmap.org/copyright"
		class="underline underline-offset-[3px] hover:text-copper">© OpenStreetMap contributors</a
	>
</p>

<style>
	.country {
		opacity: 0.7;
	}
	@media (prefers-reduced-motion: no-preference) {
		.country {
			animation: breathe 1.6s ease-in-out infinite;
		}
	}
	@keyframes breathe {
		0%,
		100% {
			opacity: 0.45;
		}
		50% {
			opacity: 0.9;
		}
	}
</style>
