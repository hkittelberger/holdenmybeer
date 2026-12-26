<script lang="ts">
	import { barLabels } from './barLabels';
	import { fmt } from './tokens';

	let {
		data,
		selected,
		onselect,
		label = 'Pick a year',
		height = 220
	}: {
		data: { year: number; minutes: number }[];
		selected: number | null;
		onselect?: (y: number) => void;
		label?: string;
		height?: number;
	} = $props();

	const max = $derived(Math.max(1, ...data.map((d) => d.minutes)));

	let width = $state(0);
	const gap = $derived(width / data.length < 28 ? 3 : 8);
	const labels = $derived.by(() => {
		const values = data.map((d) => d.minutes);
		const chosen = data.findIndex((d) => d.year === selected);
		return barLabels(values, width, 6, chosen >= 0 ? chosen : values.indexOf(max));
	});
</script>

<div
	bind:clientWidth={width}
	class="flex"
	style="height:{height}px; gap:{gap}px"
	role={onselect ? 'group' : undefined}
	aria-label={onselect ? label : undefined}
>
	{#each data as d, i (d.year)}
		{@const h = (d.minutes / max) * 100}
		<!-- min-w-0: the bars share the width evenly, whatever their labels need -->
		<div class="flex min-w-0 flex-1 flex-col items-center">
			<span class="mb-1 h-[15px] font-mono text-[10px] whitespace-nowrap text-ink-faint"
				>{width ? labels[i] : ''}</span
			>
			<div class="flex w-full flex-1 items-end">
				{#if onselect}
					<button
						type="button"
						onclick={() => onselect(d.year)}
						aria-pressed={d.year === selected}
						aria-label="{d.year}: {fmt(d.minutes)} minutes{d.year === selected ? ' (showing)' : ''}"
						class="w-full rounded-[1px] transition-colors duration-150 {d.year === selected
							? 'bg-copper'
							: 'bg-bar-inactive hover:bg-copper-light'}"
						style="height:max(3px, {h}%)"
					></button>
				{:else}
					<div
						class="w-full rounded-[1px] {d.year === selected ? 'bg-copper' : 'bg-bar-inactive'}"
						style="height:max(3px, {h}%)"
					></div>
				{/if}
			</div>
			<span class="mt-1.5 font-mono text-[10px] text-ink-faintest">{String(d.year).slice(2)}</span>
		</div>
	{/each}
</div>
