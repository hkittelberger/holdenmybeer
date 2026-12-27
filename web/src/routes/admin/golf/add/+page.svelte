<script lang="ts">
	import { tick } from 'svelte';
	import { getJson } from '$lib/admin/decisions.svelte';
	import { fetchAerial } from '$lib/admin/golf/aerial';
	import CourseForm from '$lib/admin/golf/CourseForm.svelte';
	import GolfPage from '$lib/admin/golf/GolfPage.svelte';
	import LookupSearch from '$lib/admin/LookupSearch.svelte';
	import { outline, solid } from '$lib/admin/styles';
	import type { CourseFields } from '$lib/golf/course';
	import { placeName } from '$lib/golf/places';
	import { LISTS } from '$lib/golf/rankings';
	import type { CourseHit } from '$lib/golf/types';
	import type { RankFound } from '$lib/server/golf-rankings';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let query = $state('');
	/** what the form opened with; no form until something is picked */
	let start = $state.raw<CourseFields>();
	/** not in the search, so its position is pasted */
	let byHand = $state(false);
	let form = $state<CourseForm>();
	let added = $state<{ id: number; name: string; count: number; ranks: RankFound[] }>();

	/** what became of the new course's aerial view */
	let aerial = $state('');
	async function getAerial(id: number) {
		aerial = 'Fetching its aerial view…';
		const mine = () => added?.id === id;
		try {
			await fetchAerial(id);
			if (mine()) aerial = 'Its aerial view is ready.';
		} catch (e) {
			if (mine())
				aerial = `No aerial view yet. ${(e as Error).message} You can also do that on its page.`;
		}
	}

	const course = (hit?: CourseHit): CourseFields => ({
		name: hit?.name ?? '',
		formerNames: [],
		city: hit?.city ?? '',
		region: hit?.region ?? '',
		country: hit?.country ?? '',
		position: hit
			? {
					lat: hit.lat,
					lng: hit.lng,
					source: 'osm',
					osmType: hit.osmType,
					osmId: hit.osmId,
					bbox: hit.bbox
				}
			: null,
		played: null,
		architects: [],
		usOpenYears: [],
		pgaTourSite: false,
		collegeHome: null,
		closed: false,
		aerialHidden: false,
		privateNote: ''
	});

	async function open(hit?: CourseHit) {
		added = undefined;
		byHand = !hit;
		if (form && hit) form.place(course(hit));
		else if (!form) start = course(hit);
	}
	function clear() {
		start = undefined;
		query = '';
	}

	const find = async (q: string) =>
		(await getJson<{ results: CourseHit[] }>(`/admin/golf/search?q=${encodeURIComponent(q)}`))
			.results;
</script>

<GolfPage
	title="Add a course"
	note="Look it up, check the pin, fill in the rest"
	crumb={{ label: 'Add a course', href: '/admin/golf/add' }}
>
	{#if added}
		<div role="status" class="mb-[18px] rounded-sm border border-mark bg-rough px-3.5 py-3">
			<p class="text-[15px] font-semibold">Saved ✓ {added.name}</p>
			<p class="text-[14px] text-ink-muted">
				That makes {added.count} courses.
				<a href="/admin/golf/{added.id}" class="text-copper underline underline-offset-3">Open it</a
				>
			</p>
			{#each added.ranks as r (r.list)}
				<p class="text-[14px] text-ink-muted">
					It’s #{r.rank} on {LISTS[r.list].title}, {r.edition}.
				</p>
			{/each}
			{#if aerial}<p class="text-[13px] text-ink-muted">{aerial}</p>{/if}
		</div>
	{/if}

	<LookupSearch
		label="Find a course"
		placeholder="course name"
		working="Searching"
		id={(h) => `${h.osmType}/${h.osmId}`}
		onpick={open}
		{find}
		bind:query
	>
		{#snippet row(h)}
			<span class="min-w-0 flex-1">
				<span class="block text-[15px] leading-5">{h.name}</span>
				<span class="block text-[13px] leading-[18px] text-ink-muted">{placeName(h)}</span>
			</span>
		{/snippet}
		{#snippet otherwise(after, close)}
			{@const byPaste = () => {
				close();
				open();
			}}
			{#if after === 'results'}
				<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-ink-muted">
					<p class="text-[14px]">
						Not here?
						<button
							type="button"
							class="text-copper underline underline-offset-3 max-[780px]:min-h-11"
							onclick={byPaste}>Paste coordinates</button
						>
					</p>
					<p class="text-[12px]">© OpenStreetMap contributors</p>
				</div>
			{:else}
				<button type="button" class={after === 'nothing' ? solid : outline} onclick={byPaste}
					>Paste coordinates</button
				>
			{/if}
		{/snippet}
	</LookupSearch>

	{#if start}
		<div class="mt-[22px] border-t border-rule pt-[22px]">
			<CourseForm
				bind:this={form}
				course={start}
				save="Save course"
				architects={data.architects}
				others={data.courses}
				paste={byHand}
				onsaved={async (result) => {
					added = result?.added as typeof added;
					aerial = '';
					if (result?.aerial) getAerial(Number(result.aerial));
					clear();
					await tick();
					scrollTo({ top: 0 });
				}}
			>
				{#snippet extra()}
					<button type="button" class={outline} onclick={clear}>Clear</button>
				{/snippet}
			</CourseForm>
		</div>
	{/if}
</GolfPage>
