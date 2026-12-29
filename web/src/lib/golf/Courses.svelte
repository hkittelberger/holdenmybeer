<!-- The /courses page once its data is there. -->
<script lang="ts">
	import { afterNavigate, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { tick, untrack } from 'svelte';
	import Seo from '$lib/components/Seo.svelte';
	import RankBoard from '$lib/design/RankBoard.svelte';
	import SectionHeader from '$lib/design/SectionHeader.svelte';
	import CourseFilters from '$lib/golf/CourseFilters.svelte';
	import CourseMap from '$lib/golf/CourseMap.svelte';
	import CourseTable from '$lib/golf/CourseTable.svelte';
	import FarthestPoints from '$lib/golf/FarthestPoints.svelte';
	import MapFailed from '$lib/golf/MapFailed.svelte';
	import HoleProgress, { type Marked } from '$lib/golf/HoleProgress.svelte';
	import Totals from '$lib/golf/Totals.svelte';
	import Wishlist from '$lib/golf/Wishlist.svelte';
	import YearChart from '$lib/golf/YearChart.svelte';
	import { PAGE, byDate, fits, wishlistIn } from '$lib/golf/filters';
	import { Filters } from '$lib/golf/filters.svelte';
	import { whenPlayed } from '$lib/golf/course';
	import { countryName, regionKey, regionName } from '$lib/golf/places';
	import {
		GOAL,
		byArchitect,
		countBy,
		isState,
		listed,
		pace,
		perYear,
		type Farthest,
		type PublicCourse,
		type PublicGolf
	} from '$lib/golf/public';

	let { data }: { data: PublicGolf & { shapes: Record<string, string> } } = $props();

	const filters = new Filters(page.url.searchParams);
	afterNavigate(({ type, to }) => {
		if (type !== 'enter' && to) filters.read(to.url.searchParams);
	});
	// keep the address in step, but not on every key: Safari allows 100 changes in 30 seconds
	$effect(() => {
		const { search } = filters;
		const timer = setTimeout(() => {
			if (search !== untrack(() => location.search))
				replaceState(location.pathname + search + location.hash, page.state);
		}, 250);
		return () => clearTimeout(timer);
	});

	const matches = $derived(
		byDate(
			data.courses.filter((c) => fits(c, filters.values)),
			filters.values.sort === 'oldest'
		)
	);

	// ── moving to what was chosen ──
	let list = $state<HTMLElement>();
	const show = (el: Element | null | undefined, block: ScrollLogicalPosition) =>
		el?.scrollIntoView({
			block,
			behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
		});
	let mapFailed = $state(false);
	/** After a click on the chart or a board. */
	async function toMap(on = true) {
		if (!on) return;
		await tick(); // the chips above the map move it
		show(mapFailed ? list : document.getElementById('map'), 'start');
	}
	/** Opens a course on the map, from a row or a suggestion, and marks its row. */
	function openCourse(c: PublicCourse, e: MouseEvent, from: () => HTMLElement | null) {
		const at = matches.indexOf(c);
		if (filters.active && at >= 0) filters.values.page = Math.floor(at / PAGE) + 1;
		filters.open({ kind: 'course', slug: c.slug }, e, from);
		if (!mapFailed) toMap();
	}
	/** One of the farthest points. A filter that hides it goes. */
	async function openFarthest({ courses }: Farthest, e: MouseEvent) {
		const button = e.currentTarget as HTMLElement;
		const [c] = courses;
		if (!matches.includes(c)) filters.clear();
		if (!mapFailed) {
			filters.open({ kind: courses.length > 1 ? 'site' : 'course', slug: c.slug }, e, () => button);
			toMap();
			return;
		}
		filters.set({ view: 'all', page: Math.floor(matches.indexOf(c) / PAGE) + 1 });
		filters.open({ kind: 'course', slug: c.slug }, e, () => button);
		await tick();
		show(rowOf(c), 'center');
	}
	let mapPlace: HTMLElement;
	let reload = false;
	function retryMap() {
		if (reload) return location.reload(); // the filters are in the address
		mapFailed = false;
		mapPlace.focus({ preventScroll: true }); // the button that was pressed is gone
	}
	const rowOf = (c: PublicCourse) =>
		document.querySelector<HTMLElement>(`#course-${CSS.escape(c.slug)} button`);

	const played = $derived(data.courses.length);
	const bySlug = $derived(new Map(data.courses.map((c) => [c.slug, c])));
	const places = $derived(countBy(data.courses));
	const states = $derived(places.filter(isState).length);
	const countries = $derived([...new Set(places.map((p) => p.country))].map(countryName));

	const milestones = $derived(
		data.milestones.flatMap(({ number, slug }): Marked[] => {
			const c = bySlug.get(slug);
			return c ? [{ number, name: c.name, when: whenPlayed(c) }] : [];
		})
	);
	const latest = $derived.by((): Marked | null => {
		const c = data.latest ? bySlug.get(data.latest) : undefined;
		if (c) return { number: played, name: c.name, when: whenPlayed(c) };
		const year = data.courses[0]?.year;
		if (!year) return null;
		const n = data.courses.filter((c) => c.year === year).length;
		return { number: played, name: null, when: `One of ${n} played in ${year}` };
	});

	const stateRows = $derived(
		places
			.filter((p) => p.country === 'US')
			.map((p) => ({
				key: regionKey(p),
				primary: regionName(p),
				value: p.count,
				shape: data.shapes[p.region] ? { viewBox: '0 0 40 40', d: data.shapes[p.region] } : null
			}))
	);
	const architects = $derived(
		byArchitect(data.courses).map(({ name, count }) => ({ key: name, primary: name, value: count }))
	);
	const credited = $derived(data.courses.filter((c) => c.architects.length).length);
	const courses = (n: number) => (n === 1 ? 'course' : 'courses');

	const totals = $derived([
		{
			label: 'Courses',
			value: played,
			note: `${+((played / GOAL) * 100).toFixed(1)}% of the goal`
		},
		{
			label: 'States',
			value: states,
			of: 50,
			note: states < 50 ? `${50 - states} still to play` : 'Every one'
		},
		{ label: 'Countries', value: countries.length, note: listed(countries) },
		...(data.top100
			? [
					{
						label: 'Top 100 public',
						value: data.top100.courses.filter((c) => c.slug).length,
						of: data.top100.courses.length,
						note: `Golf Digest, ${data.top100.edition}`
					}
				]
			: [])
	]);
</script>

<Seo
	title="Golf courses"
	description="Playing {GOAL} golf courses: {played} so far, in {states} states and {countries.length} {countries.length ===
	1
		? 'country'
		: 'countries'}."
	path="/courses"
/>

<section aria-label="The goal">
	<div class="[&>div]:mb-5">
		<SectionHeader
			wide
			kicker="Section A — The goal"
			title="Play {GOAL} golf courses"
			aside="After the 13th at Augusta"
		/>
	</div>
	<HoleProgress
		{played}
		{latest}
		{milestones}
		pace={pace(
			data.courses.map((c) => c.year),
			data.thisYear
		)}
	/>
	<div class="mt-8"><Totals items={totals} /></div>

	{#if played}
		<div class="mt-12 max-[780px]:mt-8">
			<YearChart
				data={perYear(data.courses, data.thisYear)}
				selected={filters.year}
				onselect={(y) => toMap(filters.toggleYear(y))}
			/>
		</div>
		<div class="mt-6 grid gap-6 min-[780px]:grid-cols-2">
			<RankBoard
				title="By state"
				noun={stateRows.length === 1 ? 'state' : 'states'}
				items={stateRows}
				visual="state"
				showBar
				compact
				valueSuffix={courses}
				selected={filters.values.place}
				onselect={(it) => toMap(filters.togglePlace(it.key))}
			/>
			<!-- shown even with gaps, so it says how many courses it covers -->
			<RankBoard
				title="By architect"
				note={credited < played ? `${credited} of ${played} credited` : ''}
				noun={architects.length === 1 ? 'architect' : 'architects'}
				items={architects}
				visual="initials"
				showBar
				compact
				valueSuffix={courses}
				selected={filters.values.architect}
				onselect={(it) => toMap(filters.toggleArchitect(it.key))}
			/>
		</div>
	{/if}
</section>

{#snippet search()}
	<CourseFilters
		{filters}
		courses={data.courses}
		{matches}
		thisYear={data.thisYear}
		onpick={openCourse}
	/>
{/snippet}

<section aria-label="The map" class="mt-24 max-[780px]:mt-16">
	<SectionHeader
		wide
		kicker="Section B — The map"
		title="Where I’ve played"
		aside={played
			? `${played} ${courses(played)} in ${listed([
					...(states ? [`${states} ${states === 1 ? 'state' : 'states'}`] : []),
					...countries.filter((c) => c !== 'United States')
				])}.`
			: ''}
	/>
	{#if played}<div class="mb-6">{@render search()}</div>{/if}
	<div
		bind:this={mapPlace}
		id="map"
		tabindex="-1"
		class="scroll-mt-24 outline-none max-[780px]:scroll-mt-20"
	>
		{#if mapFailed}
			<MapFailed onretry={retryMap} onlist={() => show(list, 'start')} />
		{:else}
			<CourseMap
				{filters}
				{data}
				{matches}
				onfail={(code) => {
					mapFailed = true;
					reload = code;
				}}
			/>
		{/if}
	</div>
	<FarthestPoints courses={data.courses} onpick={openFarthest} />
</section>

<section
	bind:this={list}
	id="list"
	aria-label="Every course"
	class="mt-24 scroll-mt-6 max-[780px]:mt-16"
>
	<SectionHeader
		wide
		kicker="Section C — The courses"
		title="Every course so far"
		aside="Each opens on the map."
	/>
	{#if played}
		{@render search()}
		<CourseTable
			{filters}
			courses={data.courses}
			{matches}
			wishlist={wishlistIn(filters.values.place, data)}
			onpick={(c, e) => openCourse(c, e, () => rowOf(c))}
		/>
	{:else}
		<p class="text-ink-muted">No courses yet.</p>
	{/if}
</section>

<section aria-label="The wishlist" class="mt-24 max-[780px]:mt-16">
	<SectionHeader wide kicker="Section D — The wishlist" title="Still to play" />
	<Wishlist list={data.top100} picks={data.picks} bind:onMap={filters.wishlist} />
</section>
