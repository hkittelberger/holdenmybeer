<script lang="ts">
	import { field, outline } from '$lib/admin/styles';
	import { matchesSearch, whenPlayed, type CourseRow } from '$lib/golf/course';
	import { placeName } from '$lib/golf/places';

	let {
		courses,
		suggested = [],
		placeholder = 'find one of your courses',
		onpick,
		onclose
	}: {
		/** the ones that can be picked */
		courses: CourseRow[];
		/** listed before anything is typed */
		suggested?: CourseRow[];
		placeholder?: string;
		onpick: (course: CourseRow) => void;
		onclose: () => void;
	} = $props();

	const MOST = 30;
	let query = $state('');
	const found = $derived(query.trim() ? courses.filter((c) => matchesSearch(c, query)) : suggested);
</script>

<!-- picks from the courses already added -->
<div class="bg-copper-wash p-3">
	<div class="flex gap-2">
		<input
			type="text"
			autocomplete="off"
			aria-label="Search my courses"
			{placeholder}
			class={field}
			bind:value={query}
			{@attach (el) => el.focus({ preventScroll: true })}
			onkeydown={(e) => {
				if (e.key === 'Escape') onclose();
				if (e.key === 'Enter') {
					e.preventDefault();
					if (query.trim() && found.length === 1) onpick(found[0]);
				}
			}}
		/>
		<button type="button" class={outline} onclick={onclose}>Cancel</button>
	</div>
	{#if found.length}
		<ul
			class="mt-2.5 max-h-[300px] overflow-y-auto rounded-sm border border-border-strong bg-raised"
		>
			{#each found.slice(0, MOST) as c (c.id)}
				<li class="border-b border-rule last:border-0">
					<button
						type="button"
						class="flex min-h-[54px] w-full items-center gap-3 px-3.5 py-2 text-left hover:bg-rowhover focus-visible:-outline-offset-2"
						onclick={() => onpick(c)}
					>
						<span class="min-w-0 flex-1">
							<span class="block text-[15px] leading-5">{c.name}</span>
							<span class="block text-[13px] leading-[19px] text-ink-muted"
								>{placeName(c)} · {whenPlayed(c.played)}</span
							>
						</span>
						<span class="u-caps font-mono text-[10px] tracking-[0.08em] text-copper">Select</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
	<p role="status" class="text-[13px] text-ink-muted {query.trim() ? 'mt-2' : ''}">
		{#if !query.trim()}{:else if !found.length}None of your courses match “{query.trim()}”, or it’s
			in the list already.
		{:else if found.length > MOST}{found.length} match. Type more to narrow it down.{/if}
	</p>
</div>
