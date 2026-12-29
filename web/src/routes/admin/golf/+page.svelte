<script lang="ts">
	import { page as current } from '$app/state';
	import GolfPage from '$lib/admin/golf/GolfPage.svelte';
	import { field, formLabel, outline } from '$lib/admin/styles';
	import Pager from '$lib/design/Pager.svelte';
	import { matchesSearch, whenPlayed, type CourseRow } from '$lib/golf/course';
	import { placeName } from '$lib/golf/places';
	import type { PageProps, Snapshot } from './$types';

	let { data }: PageProps = $props();

	const SIZE = 10;
	const lacks = {
		all: () => true,
		architect: (c: CourseRow) => !c.architects.length,
		photo: (c: CourseRow) => !c.hasPhoto
	};
	type Lack = keyof typeof lacks;

	let query = $state('');
	let lack = $state<Lack>('all');
	let page = $state(0);
	let width = $state(1440);

	const filters = $derived(
		(
			[
				['all', 'All'],
				['architect', 'No architect'],
				['photo', 'No photo']
			] as [Lack, string][]
		).map(([key, label]) => ({ key, label, count: data.courses.filter(lacks[key]).length }))
	);
	const found = $derived(
		data.courses.filter((c) => lacks[lack](c) && (!query.trim() || matchesSearch(c, query)))
	);
	const pages = $derived(Math.ceil(found.length / SIZE));
	const at = $derived(Math.min(page, Math.max(0, pages - 1)));
	const shown = $derived(found.slice(at * SIZE, (at + 1) * SIZE));

	const gaps = (c: CourseRow) =>
		[!c.architects.length && 'No architect', !c.hasPhoto && 'No photo'].filter(Boolean).join(' · ');

	function reset() {
		query = '';
		lack = 'all';
		page = 0;
	}

	// Back from editing a course: the same search and page.
	export const snapshot: Snapshot<{ query: string; lack: Lack; page: number }> = {
		capture: () => ({ query, lack, page }),
		restore: (s) => ({ query, lack, page } = s)
	};
</script>

<svelte:window bind:innerWidth={width} />

<GolfPage title="All courses" current="Courses" add>
	{#if current.state.deleted}
		<p
			role="status"
			class="mb-[18px] rounded-sm border border-mark bg-rough px-3.5 py-3 text-[15px] font-semibold"
		>
			Deleted {current.state.deleted}
		</p>
	{/if}
	<label class="block">
		<span class={formLabel}>Search</span>
		<input
			type="search"
			placeholder="course, city, state or year"
			class={field}
			bind:value={query}
			oninput={() => (page = 0)}
		/>
	</label>
	<div class="mt-3.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
		<div
			role="group"
			aria-label="Show"
			class="flex overflow-hidden rounded-sm border border-border-strong max-[780px]:w-full"
		>
			{#each filters as f (f.key)}
				<button
					type="button"
					aria-pressed={lack === f.key}
					onclick={() => {
						lack = f.key;
						page = 0;
					}}
					class="min-h-9 border-l border-border-strong px-3 font-mono text-[11px] tracking-[0.06em] uppercase first:border-l-0 focus-visible:-outline-offset-2 max-[780px]:min-h-[52px] max-[780px]:flex-1 max-[780px]:px-1 max-[780px]:text-[12px] max-[780px]:tracking-normal max-[780px]:normal-case {lack ===
					f.key
						? 'bg-copper text-copper-text'
						: 'bg-raised text-ink-muted hover:text-copper'}"
				>
					{f.label} <span class="max-[780px]:block">{f.count}</span>
				</button>
			{/each}
		</div>
		<p aria-live="polite" class="font-mono text-[12px] text-ink-muted">
			{found.length
				? `${at * SIZE + 1}–${at * SIZE + shown.length} of ${found.length}`
				: 'No courses'}
		</p>
	</div>

	<ul class="-mx-5 mt-2.5 border-y border-rule max-[780px]:-mx-4">
		{#each shown as c (c.id)}
			<li class="border-b border-rule last:border-0">
				<a
					href="/admin/golf/{c.id}"
					class="flex min-h-[58px] items-center gap-x-7 px-5 py-2 hover:bg-rowhover focus-visible:-outline-offset-2 max-[780px]:min-h-[74px] max-[780px]:gap-x-3 max-[780px]:px-4"
				>
					<span class="flex min-w-0 flex-1 items-center gap-x-7 max-[780px]:block">
						<span class="block min-w-0 flex-1">
							<span class="block text-[15px] leading-5">{c.name}</span>
							<span class="block text-[13px] leading-[19px] text-ink-muted">{placeName(c)}</span>
						</span>
						<span class="block font-mono text-[12px] leading-[18px] text-copper">{gaps(c)}</span>
					</span>
					<span class="min-w-[62px] text-right font-mono text-[13px] text-ink-muted"
						>{whenPlayed(c.played)}</span
					>
					<span
						aria-hidden="true"
						class="-ml-3 font-mono text-[12px] text-copper max-[780px]:hidden">Edit</span
					>
				</a>
			</li>
		{:else}
			<li class="px-5 py-8 text-center">
				<p class="text-[15px]">
					{query.trim() ? `Nothing matches “${query.trim()}”.` : 'Nothing is missing here.'}
				</p>
				<button type="button" class="{outline} mt-3" onclick={reset}>Show all courses</button>
			</li>
		{/each}
	</ul>
	<div class="mt-4 flex justify-end font-mono text-[12px] max-[780px]:justify-center">
		<Pager
			bind:page={() => at, (p) => (page = p)}
			count={pages}
			phone={width <= 780}
			label="Course pages"
		/>
	</div>
</GolfPage>
