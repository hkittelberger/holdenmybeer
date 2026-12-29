<!-- The map's place, at its final size from the start, with the key and the credit. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import MapKey from './MapKey.svelte';

	let {
		text = 'Loading the map',
		most,
		top10 = false,
		children
	}: {
		/** instead of the map */
		text?: string;
		/** for the key: the most courses in a state under 100, and if there is a top 10 */
		most?: number;
		top10?: boolean;
		children?: Snippet;
	} = $props();
</script>

<div id="map" class="relative isolate scroll-mt-24 max-[780px]:scroll-mt-20">
	<div
		class="mat relative grid h-[500px] place-items-center overflow-hidden rounded-[3px] bg-map-land max-[780px]:-mx-[22px] max-[780px]:rounded-none min-[780px]:h-[540px] min-[1180px]:h-[640px]"
	>
		{#if text}
			<p class="u-caps font-mono text-[11px] tracking-[0.16em] text-ink-faint">{text}</p>
		{/if}
		{@render children?.()}
	</div>
	<!-- on the map when there is room; under it, it keeps its place while loading -->
	<div class={text ? 'min-[1180px]:hidden' : ''}><MapKey {most} {top10} /></div>
</div>
<p class="mt-2 text-right font-mono text-[11px] text-ink-muted">
	<a
		href="https://www.openstreetmap.org/copyright"
		class="underline underline-offset-[3px] hover:text-copper">© OpenStreetMap contributors</a
	>
</p>
