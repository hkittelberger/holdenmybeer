<script lang="ts">
	import Breadcrumbs from '$lib/components/Breadcrumbs.svelte';
	import Seo from '$lib/components/Seo.svelte';
	import SectionHeader from '$lib/design/SectionHeader.svelte';
	import HoleProgress, { type Marked } from '$lib/golf/HoleProgress.svelte';
	import Totals from '$lib/golf/Totals.svelte';
	import { whenPlayed } from '$lib/golf/course';
	import { countryName } from '$lib/golf/places';
	import { GOAL, countBy, isState, listed, pace } from '$lib/golf/public';

	let { data } = $props();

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
	</section>
</div>
