<script lang="ts">
	import { mmss } from '$lib/design/tokens';
	import type { SongReview } from '$lib/song-tools';
	import { plural, type DecisionQueue } from './decisions.svelte';
	import { outline, pendingNote, solid } from './styles';
	import Thumb from './Thumb.svelte';

	let { reviews, queue }: { reviews: SongReview[]; queue: DecisionQueue } = $props();

	const STEP = 10;
	let shown = $state(STEP);

	function why(r: SongReview): string {
		const a = r.song.duration_ms;
		const b = r.against.duration_ms;
		switch (r.reason) {
			case 'length':
				return a && b
					? `${plural(Math.round(Math.abs(a - b) / 1000), 'second')} apart`
					: 'Different lengths';
			case 'guest credit':
				return 'Different guest credits';
			case 'same album':
				return 'More than one on the same album';
			case 'generic title':
				return 'Common title, could be unrelated';
			default:
				return 'Length unknown';
		}
	}
</script>

{#snippet side(v: SongReview['song'])}
	<div class="flex min-w-0 items-start gap-3">
		<Thumb src={v.cover_url} size="size-12" />
		<div class="min-w-0">
			<p class="text-[14px] leading-snug break-words">{v.name}</p>
			<p class="mt-0.5 text-[12px] leading-snug break-words text-ink-muted">
				{v.album ?? 'No album'}{v.year ? `, ${v.year}` : ''}
			</p>
			<p class="mt-1 font-mono text-[11px] text-ink-muted">
				{v.duration_ms ? mmss(v.duration_ms) : '?:??'} · {plural(v.plays, 'play')}{v.releases > 1
					? ` · ${v.releases} releases`
					: ''}
			</p>
			<a
				href="https://open.spotify.com/track/{v.uri.split(':').at(-1)}"
				target="_blank"
				rel="noreferrer"
				class="mt-0.5 inline-block text-[12px] text-copper underline underline-offset-4">Listen</a
			>
		</div>
	</div>
{/snippet}

<section aria-labelledby="to-review" class="px-5 pt-4 pb-2">
	<div class="flex flex-wrap items-baseline justify-between gap-x-4">
		<h3 id="to-review" class="text-[15px] font-semibold">Songs to review</h3>
		{#if reviews.length}
			<p class="text-[12px] text-ink-muted">
				{plural(reviews.length, 'possible match', 'possible matches')}, most played first
			</p>
		{/if}
	</div>
	{#each reviews.slice(0, shown) as r (r.key)}
		{@const mark = queue.marks[r.key]}
		<div class="border-b border-rule py-4 last:border-0" aria-busy={!!mark}>
			<p class="text-[12px] text-ink-muted">
				{r.song.artist ?? 'Unknown artist'} · {why(r)}
			</p>
			<div class="mt-2.5 grid gap-4 sm:grid-cols-2 {mark ? 'opacity-50' : ''}">
				{@render side(r.against)}
				{@render side(r.song)}
			</div>
			<div class="mt-3 flex min-h-9 items-center gap-2">
				{#if mark}
					<span class={pendingNote}>{mark}</span>
				{:else}
					<button
						type="button"
						class={solid}
						aria-label="Merge the two versions of {r.song.name}"
						onclick={() =>
							queue.send(r.key, 'Merging…', {
								op: 'merge',
								song: r.key,
								into: r.against_key
							})}>Merge</button
					>
					<button
						type="button"
						class={outline}
						aria-label="Keep the two versions of {r.song.name} separate"
						onclick={() =>
							queue.send(r.key, 'Keeping separate…', {
								op: 'keep',
								song: r.key,
								against: r.against_key
							})}>Keep separate</button
					>
				{/if}
			</div>
		</div>
	{:else}
		<p class="py-4 text-[13px] text-ink-muted">
			Nothing to review. New uncertain matches show up here.
		</p>
	{/each}
	{#if reviews.length > shown}
		<div class="py-3">
			<button type="button" class={outline} onclick={() => (shown += STEP)}>
				Show {Math.min(STEP, reviews.length - shown)} more
			</button>
		</div>
	{/if}
</section>
