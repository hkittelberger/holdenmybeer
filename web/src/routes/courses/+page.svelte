<script lang="ts">
	import { afterNavigate, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import Breadcrumbs from '$lib/components/Breadcrumbs.svelte';
	import Seo from '$lib/components/Seo.svelte';
	import RankBoard from '$lib/design/RankBoard.svelte';
	import SectionHeader from '$lib/design/SectionHeader.svelte';
	import HoleProgress, { type Marked } from '$lib/golf/HoleProgress.svelte';
	import Totals from '$lib/golf/Totals.svelte';
	import YearChart from '$lib/golf/YearChart.svelte';
	import { Filters } from '$lib/golf/filters.svelte';
	import { whenPlayed } from '$lib/golf/course';
	import { countryName, regionKey, regionName } from '$lib/golf/places';
	import { GOAL, byArchitect, countBy, isState, listed, pace, perYear } from '$lib/golf/public';

	let { data } = $props();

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

<Breadcrumbs
	items={[
		{ label: 'Home', href: '/' },
		{ label: 'Courses', href: '/courses' }
	]}
/>

<div class="mx-auto max-w-[1180px] px-[22px] pt-10 pb-16">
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
					onselect={(y) => filters.toggleYear(y)}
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
					onselect={(it) => filters.togglePlace(it.key)}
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
					onselect={(it) => filters.toggleArchitect(it.key)}
				/>
			</div>
		{/if}
	</section>
</div>
