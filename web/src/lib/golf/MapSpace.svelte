<!-- The map's place, at its final size from the start, and the credit under it. -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	let { text = 'Loading the map', children }: { text?: string; children?: Snippet } = $props();
</script>

<div
	class="mat relative grid h-[500px] place-items-center bg-map-land max-[780px]:-mx-[22px] min-[780px]:h-[540px] min-[1180px]:h-[640px]"
>
	{#if text}
		<p class="u-caps font-mono text-[11px] tracking-[0.16em] text-ink-faint">{text}</p>
	{/if}
	{@render children?.()}
</div>
<p class="mt-2 text-right font-mono text-[11px] text-ink-muted">
	<a
		href="https://www.openstreetmap.org/copyright"
		class="underline underline-offset-[3px] hover:text-copper">© OpenStreetMap contributors</a
	>
</p>
