<!-- The top 10, or every course that fits the filters, ten at a time. -->
<script lang="ts">
	import MetricToggle from '$lib/design/MetricToggle.svelte';
	import Pager from '$lib/design/Pager.svelte';
	import CourseBadge from './CourseBadge.svelte';
	import { badgesOf } from './badges';
	import type { Filters } from './filters.svelte';
	import { PAGE } from './filters';
	import { fromRegionKey, placeName, regionKey, regionName } from './places';
	import type { PublicCourse } from './public';
	import { whenPlayed } from './course';

	let {
		filters,
		courses,
		matches,
		wishlist
	}: {
		filters: Filters;
		courses: PublicCourse[];
		/** the ones that fit, in the chosen order */
		matches: PublicCourse[];
		/** what is on the wishlist in the chosen place */
		wishlist: { name: string }[];
	} = $props();

	const top = $derived(
		courses.filter((c) => c.top10).sort((a, b) => (a.top10 ?? 0) - (b.top10 ?? 0))
	);
	// Until all ten are picked the page opens on the full list.
	const isTop = $derived(
		!filters.active && (filters.values.view || (top.length ? 'top' : 'all')) === 'top'
	);
	const pages = $derived(Math.max(1, Math.ceil(matches.length / PAGE)));
	const page = $derived(Math.min(filters.values.page, pages) - 1);
	const rows = $derived(isTop ? top : matches.slice(page * PAGE, (page + 1) * PAGE));
	const number = (i: number) =>
		isTop
			? String(i + 1)
			: String(page * PAGE + i + 1).padStart(String(courses.length).length, '0');

	const oldest = $derived(filters.values.sort === 'oldest');
	const count = $derived(filters.active ? `${matches.length} of ${courses.length} match` : '');
	const order = $derived(oldest ? 'Oldest first' : 'Newest first');
	/** From the top 10 it opens the full list; there it turns the order round. */
	const sort = () =>
		filters.set({
			view: isTop ? 'all' : filters.values.view,
			sort: isTop || oldest ? '' : 'oldest'
		});

	const unplayed = $derived(
		filters.values.place !== '' && !courses.some((c) => regionKey(c) === filters.values.place)
	);
	const all = $derived(`All ${courses.length}`);
	const setPage = (n: number) => {
		filters.values.page = n + 1;
		filters.selected = null;
	};
	const choose = (c: PublicCourse) =>
		(filters.selected = filters.selected === c.slug ? null : c.slug);
</script>

{#snippet note(kicker: string, title: string, text: string, button: string, go: () => void)}
	<div class="mat bg-paper">
		<div class="rounded-[3px] border border-dashed border-border-strong px-6 py-14 text-center">
			<p class="u-caps font-mono text-[11px] tracking-[0.16em] text-ink-faint">{kicker}</p>
			<h3 class="u-caps mt-2 font-display text-2xl leading-7 font-bold text-ink">{title}</h3>
			<p class="mx-auto mt-2 max-w-[420px] text-[15px] leading-[22px] text-ink-muted">{text}</p>
			<button
				type="button"
				onclick={go}
				class="mt-4 min-h-[38px] rounded-sm bg-ink px-4 text-sm text-paper transition-colors duration-150 hover:bg-copper hover:text-copper-text max-[780px]:min-h-11"
				>{button}</button
			>
		</div>
	</div>
{/snippet}

{#snippet pager(phone: boolean)}
	<Pager bind:page={() => page, setPage} count={pages} {phone} label="Pages of courses" />
{/snippet}

<div class="mt-[22px] mb-4 flex items-center justify-between gap-3.5">
	<MetricToggle
		options={['Top 10', all]}
		tall
		name="Courses to show"
		bind:value={
			() => (isTop ? 'Top 10' : all),
			(choice) => {
				if (choice === 'Top 10') filters.clear();
				filters.set({ view: choice === 'Top 10' ? 'top' : 'all' });
			}
		}
	/>
	<div class="text-right font-mono text-[12px] leading-4 tracking-[0.02em] text-ink-muted">
		<p aria-live="polite">
			{count}{#if !isTop && matches.length}<span class="max-[780px]:hidden"
					>{count ? `, ${order.toLowerCase()}` : order}</span
				>{/if}
		</p>
		{#if !isTop && matches.length}
			<!-- the column header does this on wider screens -->
			<button
				type="button"
				onclick={sort}
				class="min-h-11 underline underline-offset-[3px] hover:text-copper min-[780px]:hidden"
				>{order} <span aria-hidden="true">{oldest ? '↑' : '↓'}</span></button
			>
		{/if}
	</div>
</div>

{#if isTop && !top.length}
	{@render note(
		'Top 10',
		'Still being picked',
		'The ranking goes here once all ten are chosen. Every course is already in the full list.',
		`See all ${courses.length} courses`,
		() => filters.set({ view: 'all' })
	)}
{:else if !rows.length && unplayed}
	{@render note(
		'Not yet played',
		regionName(fromRegionKey(filters.values.place)),
		wishlist.length
			? `On my wishlist: ${wishlist
					.slice(0, 5)
					.map((w) => w.name)
					.join(', ')}${wishlist.length > 5 ? ` and ${wishlist.length - 5} more` : ''}.`
			: 'Nothing on the wishlist here.',
		'Clear all',
		() => filters.clear()
	)}
{:else if !rows.length}
	{@render note(
		'No card in this drawer',
		'Nothing matches',
		'No course fits the current search and filters.',
		'Reset filters',
		() => filters.clear()
	)}
{:else}
	<!-- Phones get the same table laid out as cards, so nothing changes shape after loading. -->
	<table
		class="mat w-full border-separate border-spacing-0 bg-paper max-[780px]:block min-[780px]:table-fixed"
	>
		<caption class="sr-only">{isTop ? 'My top 10 courses' : 'The courses I have played'}</caption>
		<thead class="max-[780px]:hidden">
			<tr class="u-caps text-left font-mono text-[11px] tracking-[0.1em] text-ink-faint">
				<th scope="col" class="w-[7%] border-b border-ink pb-2 pl-3 font-normal min-[1180px]:w-[5%]"
					>No.</th
				>
				<th scope="col" class="w-[36%] border-b border-ink pb-2 font-normal min-[1180px]:w-[29%]"
					>Course</th
				>
				<th scope="col" class="w-[16%] border-b border-ink pb-2 font-normal max-[1180px]:hidden"
					>City and state</th
				>
				<th scope="col" class="w-[17%] border-b border-ink pb-2 font-normal min-[1180px]:w-[15%]"
					>Architect</th
				>
				<th
					scope="col"
					aria-sort={isTop ? undefined : oldest ? 'ascending' : 'descending'}
					class="w-[16%] border-b border-ink pr-4 pb-1 text-right font-normal min-[1180px]:w-[12%]"
				>
					<button
						type="button"
						onclick={sort}
						class="u-caps -mr-1.5 rounded-sm px-1.5 py-1 tracking-[0.06em] whitespace-nowrap {isTop
							? 'hover:text-copper'
							: 'bg-copper text-copper-text'}"
						>First played{#if !isTop}<span aria-hidden="true">{oldest ? ' ↑' : ' ↓'}</span
							>{/if}</button
					>
				</th>
				<th scope="col" class="border-b border-ink pb-2 font-normal">Badges</th>
			</tr>
		</thead>
		<tbody class="max-[780px]:block">
			{#each rows as c, i (c.slug)}
				{@const on = filters.selected === c.slug}
				<!-- the course name is the button; a click anywhere on the row does the same -->
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
				<tr
					id="course-{c.slug}"
					onclick={() => choose(c)}
					class="row cursor-pointer transition-colors duration-150 max-[780px]:grid max-[780px]:grid-cols-[2.25rem_minmax(0,1fr)_auto] max-[780px]:py-2.5 max-[780px]:pr-2.5 max-[780px]:pl-3 min-[780px]:h-16 min-[1180px]:h-14 {on
						? 'bg-rowactive'
						: 'even:not-hover:bg-zebra hover:bg-rowhover'} {c.top10
						? 'max-[780px]:shadow-[inset_3px_0_0_var(--color-copper)] min-[780px]:[&>td:first-child]:shadow-[inset_3px_0_0_var(--color-copper)]'
						: 'max-[780px]:shadow-[inset_3px_0_0_var(--color-fairway)] min-[780px]:[&>td:first-child]:shadow-[inset_3px_0_0_var(--color-fairway)]'}"
				>
					<td
						class="font-mono text-[12px] leading-[19px] text-ink-faint max-[780px]:row-start-1 min-[780px]:pl-3"
						>{number(i)}</td
					>
					<td
						class="max-[780px]:col-start-2 max-[780px]:row-start-1 min-[780px]:py-2 min-[780px]:pr-4"
					>
						<button
							type="button"
							aria-pressed={on}
							title={c.formerNames.length ? `Formerly ${c.formerNames.join(', ')}` : undefined}
							onclick={(e) => {
								e.stopPropagation();
								choose(c);
							}}
							class="u-caps block text-left font-display text-[15px] leading-[19px] font-semibold tracking-[0.02em] text-ink"
							style="font-variation-settings:'wdth' 112">{c.name}</button
						>
						<span class="mt-0.5 block text-[13px] leading-[18px] text-ink-muted min-[1180px]:hidden"
							>{placeName(c)}</span
						>
						{#if on && c.formerNames.length}
							<span class="mt-0.5 block text-[13px] leading-[18px] text-ink-muted"
								>Formerly {c.formerNames.join(', ')}</span
							>
						{/if}
					</td>
					<td class="py-2 pr-4 text-[14px] leading-[19px] text-ink-muted max-[1180px]:hidden"
						>{placeName(c)}</td
					>
					<td
						class="text-ink-muted max-[780px]:col-start-2 max-[780px]:text-[13px] max-[780px]:leading-[18px] min-[780px]:py-2 min-[780px]:pr-4 min-[780px]:text-[14px] min-[780px]:leading-[19px]"
						>{c.architects.join(', ')}</td
					>
					<td
						class="text-right font-mono text-[13px] leading-[19px] whitespace-nowrap text-ink max-[780px]:col-start-3 max-[780px]:row-start-1 max-[780px]:pl-3 min-[780px]:pr-4"
						>{whenPlayed(c)}</td
					>
					<td
						class="max-[780px]:col-start-2 max-[780px]:col-end-4 min-[780px]:py-2 min-[780px]:pr-2"
					>
						{#if badgesOf(c).length}
							<span class="flex flex-wrap gap-[5px] max-[780px]:mt-1.5">
								{#each badgesOf(c) as b (b.text)}<CourseBadge badge={b} />{/each}
							</span>
						{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
	{#if !isTop && pages > 1}
		<div
			class="mat mt-6 flex items-center justify-between gap-4 border-t border-rule bg-paper pt-4 font-mono text-[12px] max-[780px]:flex-col max-[780px]:items-start"
		>
			<span class="tracking-[0.04em] text-ink-muted">
				{page * PAGE + 1}–{Math.min(matches.length, (page + 1) * PAGE)} of {matches.length}
			</span>
			<div class="max-[780px]:hidden">{@render pager(false)}</div>
			<div class="min-[780px]:hidden">{@render pager(true)}</div>
		</div>
	{/if}
{/if}

<style>
	/* a focused row is outlined whole, not just the name in it */
	.row:has(button:focus-visible) {
		outline: 2px solid var(--color-copper);
		outline-offset: -2px;
	}
	.row button:focus-visible {
		outline: none;
	}
</style>
