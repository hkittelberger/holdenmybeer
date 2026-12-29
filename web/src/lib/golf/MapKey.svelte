<!-- What the map's colours and pins mean. On the map from 1180px, under it below that. -->
<script lang="ts">
	import Switch from '$lib/design/Switch.svelte';

	let {
		most = 0,
		top10,
		wishlist = $bindable(false)
	}: { most?: number; top10: boolean; wishlist?: boolean } = $props();

	const shades = $derived([
		{ text: 'None', fill: 'border-border-strong bg-paper' },
		{ text: '1–4', fill: 'border-mark bg-state-1' },
		{ text: '5–9', fill: 'border-mark bg-state-2' },
		// the busiest state under 100, so the key doesn't promise shades nobody will find
		{ text: `10–${Math.max(19, most)}`, fill: 'border-mark bg-state-3' },
		{ text: '100+', fill: 'border-mark bg-state-4' }
	]);
	const item = 'flex items-center gap-1.5 whitespace-nowrap';
</script>

<div
	role="group"
	aria-label="Map key"
	class="flex font-mono text-[11px] leading-[14px] text-ink-muted max-[780px]:mt-3.5 max-[780px]:flex-col max-[780px]:gap-2.5 max-[780px]:bg-paper min-[780px]:max-[1180px]:mt-7 min-[780px]:max-[1180px]:items-center min-[780px]:max-[1180px]:justify-between min-[780px]:max-[1180px]:bg-paper min-[780px]:max-[1180px]:shadow-[0_0_0_12px_var(--color-paper)] min-[1180px]:absolute min-[1180px]:right-4 min-[1180px]:bottom-4 min-[1180px]:z-[4] min-[1180px]:w-[226px] min-[1180px]:flex-col min-[1180px]:gap-[9px] min-[1180px]:rounded-[3px] min-[1180px]:border min-[1180px]:border-border min-[1180px]:bg-raised min-[1180px]:px-[13px] min-[1180px]:pt-3 min-[1180px]:pb-2.5"
>
	<span class="u-caps text-[10px] tracking-[0.14em] text-ink-faint"
		><span class="min-[780px]:max-[1180px]:hidden">Courses{' '}</span>per state</span
	>
	<div
		class="flex gap-x-3 gap-y-1.5 max-[780px]:flex-wrap max-[780px]:justify-between min-[780px]:max-[1180px]:gap-x-3.5 min-[1180px]:flex-wrap"
	>
		{#each shades as s (s.text)}
			<span class={item}><span class="h-3 w-4 border {s.fill}"></span>{s.text}</span>
		{/each}
	</div>
	<div class="h-px bg-rule min-[780px]:max-[1180px]:hidden"></div>
	<div class="flex gap-x-3.5 max-[780px]:gap-x-9 min-[1180px]:justify-between min-[1180px]:gap-x-0">
		<span class={item}><span class="size-2.5 rounded-full bg-ink"></span>Played</span>
		{#if top10}
			<span class={item}
				><span
					class="grid size-4 place-items-center rounded-full bg-copper text-[10px] leading-none font-semibold text-copper-text"
					>1</span
				>Top 10</span
			>
		{/if}
		<span class={item}
			><span
				class="grid size-[18px] place-items-center rounded-full bg-ink text-[10px] leading-none font-medium text-raised"
				>9</span
			>Group</span
		>
	</div>
	<Switch small label="Wishlist" bind:checked={wishlist}>
		<span aria-hidden="true" class="size-2.5 rounded-full border-[1.5px] border-ink bg-raised"
		></span>
	</Switch>
</div>
