<script lang="ts">
	import type { DecisionLog, SongReview } from '$lib/song-tools';
	import DecisionList from './DecisionList.svelte';
	import EditionTools from './EditionTools.svelte';
	import ReviewList from './ReviewList.svelte';
	import SongFinder from './SongFinder.svelte';
	import type { DecisionQueue } from './decisions.svelte';

	let {
		reviews,
		decisions,
		queue
	}: { reviews: SongReview[]; decisions: DecisionLog[]; queue: DecisionQueue } = $props();
</script>

<h2
	id="merging"
	class="u-caps mt-10 font-display text-[26px] font-bold"
	style="font-variation-settings:'wdth' 116"
>
	Merging
</h2>
<p class="u-caps font-mono text-[10px] tracking-[0.1em] text-ink-faint">
	Songs and albums released more than once · charts update hourly
</p>

<div class="mt-4 divide-y divide-border rounded-[3px] border border-border bg-raised">
	<ReviewList {reviews} {queue} />
	<!-- two boxes side by side; whatever they find uses the full width below -->
	<section aria-label="Find and edit merges" class="grid gap-x-4 gap-y-3 p-5 sm:grid-cols-2">
		<SongFinder {queue} />
		<EditionTools {queue} />
	</section>
	<DecisionList {decisions} {queue} />
</div>
