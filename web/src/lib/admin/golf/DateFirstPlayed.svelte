<script lang="ts" module>
	import type { Played } from '$lib/golf/course';

	const MODES = ['Full date', 'Month', 'Year'];

	/** What the inputs hold. All three are kept, so switching back loses nothing. */
	export interface When {
		mode: string;
		date: string;
		month: string;
		year: string;
	}

	const pad = (n: number) => String(n).padStart(2, '0');
	/** Today where the curator is, not in UTC. */
	export function localToday(d = new Date()): string {
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
	}

	export function openWhen(p: Played | null): When {
		if (!p) {
			const date = localToday();
			return { mode: MODES[0], date, month: String(+date.slice(5, 7)), year: date.slice(0, 4) };
		}
		return {
			mode: MODES[p.day ? 0 : p.month ? 1 : 2],
			date: p.day && p.month ? `${p.year}-${pad(p.month)}-${pad(p.day)}` : '',
			month: p.month ? String(p.month) : '',
			year: String(p.year)
		};
	}

	/** Null until it is filled in. */
	export function readWhen(w: When): Played | null {
		if (w.mode === MODES[0]) {
			const [year, month, day] = w.date.split('-').map(Number);
			return year && month && day ? { year, month, day } : null;
		}
		const year = /^\d{4}$/.test(w.year.trim()) ? Number(w.year) : null;
		const month = w.mode === MODES[1] ? Number(w.month) || null : null;
		return year === null || (w.mode === MODES[1] && !month) ? null : { year, month, day: null };
	}
</script>

<script lang="ts">
	import MetricToggle from '$lib/design/MetricToggle.svelte';
	import { whenPlayed } from '$lib/golf/course';
	import { field, formLabel } from '$lib/admin/styles';

	let { when = $bindable() }: { when: When } = $props();

	const played = $derived(readWhen(when));
	const months = Array.from({ length: 12 }, (_, i) =>
		new Date(Date.UTC(2000, i)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })
	);

	function setMode(mode: string) {
		if (when.mode === MODES[0] && when.date) {
			when.year = when.date.slice(0, 4);
			when.month = String(+when.date.slice(5, 7));
		} else if (mode === MODES[0] && when.date.slice(0, 4) !== when.year) when.date = '';
		when.mode = mode;
	}
</script>

<div role="group" aria-label="Date first played">
	<span class={formLabel}>Date first played</span>
	<MetricToggle
		options={MODES}
		name="How exact"
		tall
		bind:value={() => when.mode, (mode) => setMode(mode)}
	/>
	<div class="mt-2.5 flex max-w-[300px] gap-2.5">
		{#if when.mode === MODES[0]}
			<input
				type="date"
				aria-label="Full date"
				class="{field} font-mono"
				min="1900-01-01"
				max={localToday()}
				bind:value={when.date}
			/>
		{:else}
			{#if when.mode === MODES[1]}
				<select aria-label="Month" class={field} bind:value={when.month}>
					<option value="">Month</option>
					{#each months as m, i (m)}<option value={String(i + 1)}>{m}</option>{/each}
				</select>
			{/if}
			<input
				type="text"
				inputmode="numeric"
				maxlength="4"
				aria-label="Year"
				placeholder="year"
				class="{field} font-mono"
				bind:value={when.year}
			/>
		{/if}
	</div>
	<p class="mt-2 text-[13px] leading-[19px] text-ink-muted">
		The public page shows month and year at most.
		{#if played}
			<br />This one shows as
			<span class="font-mono font-semibold text-ink">{whenPlayed(played)}</span>
		{/if}
	</p>
</div>
