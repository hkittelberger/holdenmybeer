<script lang="ts">
	import type { DecisionLog } from '$lib/song-tools';
	import type { DecisionQueue } from './decisions.svelte';
	import { outline, panel, pendingNote } from './styles';
	import ToolHeading from './ToolHeading.svelte';

	let { decisions, queue }: { decisions: DecisionLog[]; queue: DecisionQueue } = $props();

	const STEP = 10;
	let shown = $state(STEP);
	// "2026-12-24 21:03:11.52+00" → a date every browser parses
	const day = (at: string) =>
		new Date(at.slice(0, 19).replace(' ', 'T') + 'Z').toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
</script>

<ToolHeading title="Your decisions" note="Undo returns songs and albums to automatic matching" />
<div class="{panel} py-2">
	<ul>
		{#each decisions.slice(0, shown) as d (d.kind + d.at)}
			{@const mark = queue.marks[d.at]}
			<li class="flex items-center gap-4 border-b border-rule py-3 last:border-0">
				<p class="min-w-0 flex-1 text-[13px] leading-snug break-words">
					{d.text}
					<span class="block text-[12px] text-ink-muted">{day(d.at)}</span>
				</p>
				{#if mark}
					<span class={pendingNote}>{mark}</span>
				{:else}
					<button
						type="button"
						class={outline}
						aria-label="Undo: {d.text}"
						onclick={() => queue.send(d.at, 'Undoing…', { op: 'undo', kind: d.kind, at: d.at })}
						>Undo</button
					>
				{/if}
			</li>
		{:else}
			<li class="py-4 text-[13px] text-ink-muted">
				No manual decisions yet. Merges, splits and edition changes you make are listed here.
			</li>
		{/each}
	</ul>
	{#if decisions.length > shown}
		<div class="py-3">
			<button type="button" class={outline} onclick={() => (shown += STEP)}>Show more</button>
		</div>
	{/if}
</div>
