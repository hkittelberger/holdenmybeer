<script lang="ts">
	import { onMount } from 'svelte';
	import BarChart from '$lib/design/BarChart.svelte';

	let {
		data,
		selected,
		onselect
	}: {
		data: { year: number; value: number }[];
		selected: number | null;
		onselect: (year: number) => void;
	} = $props();

	// The bars are thin on a phone, so there a tap only picks one, and the
	// button under the chart uses it.
	let phone = $state(false);
	let picked = $state<number | null>(null);
	onMount(() => {
		const query = matchMedia('(max-width: 779.98px)');
		const read = () => (phone = query.matches);
		read();
		query.addEventListener('change', read);
		return () => query.removeEventListener('change', read);
	});
	const shown = $derived(phone ? (picked ?? selected ?? data.at(-1)?.year ?? null) : selected);
</script>

<section
	aria-label="New courses per year"
	class="mat rounded-[3px] border border-border bg-raised p-5 max-[780px]:p-3.5"
>
	<div class="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
		<h3 class="u-caps font-display text-[15px] font-bold tracking-[0.06em] text-ink">
			New courses per year
		</h3>
		<span
			class="u-caps font-mono text-[10px] tracking-[0.1em] text-ink-faintest max-[780px]:hidden"
		>
			Click a bar to filter the list
		</span>
	</div>
	<BarChart
		{data}
		selected={shown}
		unit="courses"
		label="Pick a year"
		onselect={(year) => (phone ? (picked = year) : onselect(year))}
		stepper={{ label: 'Show courses', onpick: onselect }}
	/>
</section>
