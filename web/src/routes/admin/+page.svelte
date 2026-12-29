<script lang="ts">
	import { enhance } from '$app/forms';
	import AreaCard from '$lib/admin/AreaCard.svelte';
	import Notice from '$lib/admin/golf/Notice.svelte';
	import { outline } from '$lib/admin/styles';
	import Breadcrumbs from '$lib/components/Breadcrumbs.svelte';
	import Seo from '$lib/components/Seo.svelte';
	import { MILESTONES, TOP } from '$lib/golf/highlights';
	import { maybeReplaced } from '$lib/golf/rankings';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const s = $derived(data.summary);

	const some = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
	const newest = $derived(s.editions.filter((e) => e.newest));
	const names = $derived([...new Set(newest.map((e) => e.edition))]);
	const open = $derived(MILESTONES.filter((n) => !s.milestones.includes(n) && n <= s.courses));

	const lacking = $derived(
		[
			s.noArchitect && `${s.noArchitect} without an architect`,
			s.noPhoto && `${s.noPhoto} without a photo`
		]
			.filter(Boolean)
			.join(', ') || 'Nothing missing'
	);
</script>

<Seo title="Admin" description="Private tools." path="/admin" noindex />
<Breadcrumbs
	items={[
		{ label: 'Home', href: '/' },
		{ label: 'Admin', href: '/admin' }
	]}
/>

<div class="mx-auto max-w-[920px] px-[22px] py-10 max-[780px]:py-6">
	<div class="flex items-start justify-between gap-4">
		<h1
			class="u-caps font-display text-[26px] leading-[30px] font-bold"
			style="font-variation-settings:'wdth' 116"
		>
			Admin
		</h1>
		<form method="POST" action="/music/admin?/logout" use:enhance>
			<button class="{outline} whitespace-nowrap">Log out</button>
		</form>
	</div>

	{#each maybeReplaced(newest, new Date().getFullYear()) as line (line)}
		<div class="mt-5"><Notice>{line}</Notice></div>
	{/each}

	<div class="mt-6 grid grid-cols-2 items-start gap-6 max-[780px]:grid-cols-1">
		<AreaCard
			title="Golf"
			note={`${some(s.courses, 'course')}${s.year ? `, ${s.inYear} new in ${s.year}` : ''}`}
			add={{ label: 'Add a course', href: '/admin/golf/add' }}
			rows={[
				{ label: 'Courses', note: lacking, count: s.courses, href: '/admin/golf' },
				{
					label: 'Top 10',
					note:
						s.top === TOP
							? 'All ten chosen'
							: s.top
								? `${some(TOP - s.top, 'place')} still empty`
								: 'Not chosen yet',
					count: `${s.top}/${TOP}`,
					href: '/admin/golf/top-10'
				},
				{
					label: 'Milestones',
					note: open.length
						? `${open.length === 1 ? 'Course' : 'Courses'} ${open.join(', ')} not chosen`
						: 'All chosen',
					count: `${s.milestones.length}/${MILESTONES.length}`,
					href: '/admin/golf/milestones'
				},
				{ label: 'Wishlist', note: 'My own picks', count: s.picks, href: '/admin/golf/wishlist' },
				{
					label: 'Rankings',
					note: names.length
						? `Current ${names.length === 1 ? 'edition' : 'editions'} ${names.join(' and ')}`
						: 'No lists yet',
					count: some(newest.length, 'list'),
					href: '/admin/golf/rankings'
				}
			]}
		/>
		<AreaCard
			title="Music"
			note={`${some(s.reviews, 'album')} rated`}
			add={{ label: 'Add an album', href: '/music/admin/edit' }}
			rows={[
				{
					label: 'Albums',
					note: 'Look up, rate, or edit a review',
					count: s.reviews,
					href: '/music/admin/edit'
				},
				{
					label: 'Top five wheel',
					note: 'Order of the library carousel',
					href: '/music/admin/edit#wheel'
				},
				{
					label: 'Merging',
					note: 'Songs and albums released more than once',
					href: '/music/admin/edit#merging'
				},
				{
					label: 'Yearly playlists',
					note: 'Links shown on the Stats page',
					href: '/music/admin/edit#playlists'
				},
				{
					label: 'Spotify profile',
					note: 'Link shown on the Stats page',
					href: '/music/admin/edit#profile'
				}
			]}
		/>
	</div>
</div>
