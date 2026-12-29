<script lang="ts">
	import { barLabels } from './barLabels';
	import { fmt } from './tokens';

	let {
		data,
		selected,
		onselect,
		label = 'Pick a year',
		height = 220,
		unit = 'minutes',
		stepper
	}: {
		data: { year: number; value: number }[];
		selected: number | null;
		onselect?: (y: number) => void;
		label?: string;
		height?: number;
		/** what is counted, as a plural */
		unit?: string;
		/** Phones only: arrows that step through the years, and a button that acts
		 *  on the chosen one. For charts whose bars are too thin to tap. */
		stepper?: { label: string; onpick: (y: number) => void };
	} = $props();

	const max = $derived(Math.max(1, ...data.map((d) => d.value)));

	const chosen = $derived(data.findIndex((d) => d.year === selected));
	let width = $state(0);
	const gap = $derived(width / data.length < 28 ? 3 : 8);
	const labels = $derived.by(() => {
		const values = data.map((d) => d.value);
		return barLabels(values, width, 6, chosen >= 0 ? chosen : values.indexOf(max));
	});
	const amount = (n: number) => `${fmt(n)} ${n === 1 ? unit.replace(/s$/, '') : unit}`;
	const step = (by: -1 | 1) => {
		const next = data[chosen < 0 ? data.length - 1 : chosen + by];
		if (next) onselect?.(next.year);
	};
	const arrow =
		'grid size-11 shrink-0 place-items-center rounded-sm border border-border-strong font-mono text-[14px] text-ink hover:border-copper hover:text-copper disabled:border-border-disabled disabled:text-border-strong';
</script>

<div
	bind:clientWidth={width}
	class="flex"
	style="height:{height}px; gap:{gap}px"
	role={onselect ? 'group' : undefined}
	aria-label={onselect ? label : undefined}
>
	{#each data as d, i (d.year)}
		{@const h = (d.value / max) * 100}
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
						aria-label="{d.year}: {amount(d.value)}{d.year === selected ? ' (showing)' : ''}"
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

{#if stepper}
	<div class="mt-3.5 hidden items-center gap-2 border-t border-rule pt-3 max-[780px]:flex">
		<button
			type="button"
			class={arrow}
			onclick={() => step(-1)}
			disabled={chosen === 0}
			aria-label="Previous year">←</button
		>
		<button
			type="button"
			class={arrow}
			onclick={() => step(1)}
			disabled={chosen === data.length - 1}
			aria-label="Next year">→</button
		>
		<p aria-live="polite" class="min-w-0 flex-1 pl-1 font-mono text-[13px] leading-[18px] text-ink">
			{#if chosen >= 0}
				<span class="block font-medium">{data[chosen].year}</span>
				<span class="text-ink-muted">{amount(data[chosen].value)}</span>
			{/if}
		</p>
		<button
			type="button"
			disabled={chosen < 0}
			onclick={() => stepper.onpick(data[chosen].year)}
			class="u-caps min-h-11 shrink-0 rounded-sm bg-ink px-3 font-mono text-[11px] tracking-[0.06em] text-paper hover:bg-copper hover:text-copper-text disabled:opacity-40"
		>
			{stepper.label}
		</button>
	</div>
{/if}
