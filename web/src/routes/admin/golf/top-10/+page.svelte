<script lang="ts">
	import CourseFinder from '$lib/admin/golf/CourseFinder.svelte';
	import GolfPage from '$lib/admin/golf/GolfPage.svelte';
	import ReorderList from '$lib/admin/golf/ReorderList.svelte';
	import SaveForm from '$lib/admin/golf/SaveForm.svelte';
	import { outline } from '$lib/admin/styles';
	import { placeName } from '$lib/golf/places';
	import { TOP } from '$lib/golf/highlights';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const course = $derived(new Map(data.courses.map((c) => [c.id, c])));
	// svelte-ignore state_referenced_locally
	let places = $state.raw(data.top);
	/** the empty place being filled */
	let finding = $state<number>();

	const filled = $derived(places.filter((p) => p !== null).length);
	const free = $derived(data.courses.filter((c) => !places.includes(c.id)));
</script>

<GolfPage
	title="Top 10"
	note="The order shown on the courses page"
	crumb={{ label: 'Top 10', href: '/admin/golf/top-10' }}
	current="Top 10"
	add
>
	<div class="-mt-3">
		<ReorderList
			bind:places={
				() => places,
				(next) => {
					places = next;
					finding = undefined;
				}
			}
			name={(id) => course.get(id)?.name ?? ''}
		>
			{#snippet full(id)}
				{@const c = course.get(id)}
				{#if c}
					<span class="block text-[15px] leading-5">{c.name}</span>
					<span class="block text-[13px] leading-[19px] text-ink-muted">{placeName(c)}</span>
				{/if}
			{/snippet}
			{#snippet empty(place)}
				<button
					type="button"
					class={outline}
					aria-label="Add a course at number {place + 1}"
					aria-expanded={finding === place}
					onclick={() => (finding = finding === place ? undefined : place)}>Add a course</button
				>
			{/snippet}
			{#snippet below(place)}
				{#if finding === place}
					<CourseFinder
						courses={free}
						onpick={(c) => {
							places = places.map((p, i) => (i === place ? c.id : p));
							finding = undefined;
						}}
						onclose={() => (finding = undefined)}
					/>
				{/if}
			{/snippet}
		</ReorderList>
	</div>
	<SaveForm
		value={places}
		save="Save order"
		note={filled === TOP
			? 'All ten are in, so the public page shows the ranking.'
			: `${filled} of ${TOP} filled. The public page shows the ranking once all ten are in.`}
		onreset={(kept) => {
			places = kept;
			finding = undefined;
		}}
	/>
</GolfPage>
