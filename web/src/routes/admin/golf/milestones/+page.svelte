<script lang="ts">
	import CourseFinder from '$lib/admin/golf/CourseFinder.svelte';
	import GolfPage from '$lib/admin/golf/GolfPage.svelte';
	import Notice from '$lib/admin/golf/Notice.svelte';
	import SaveForm from '$lib/admin/golf/SaveForm.svelte';
	import { outline } from '$lib/admin/styles';
	import { newestFirst, whenPlayed } from '$lib/golf/course';
	import { MILESTONES, yearOf, type Milestones } from '$lib/golf/highlights';
	import { placeName } from '$lib/golf/places';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const course = $derived(new Map(data.courses.map((c) => [c.id, c])));
	const years = $derived(data.courses.map((c) => c.played.year));
	// svelte-ignore state_referenced_locally
	let chosen = $state.raw<Record<number, number>>(Object.fromEntries(data.milestones));
	const value = $derived<Milestones>(
		MILESTONES.flatMap((n) => (chosen[n] ? [[n, chosen[n]] as [number, number]] : []))
	);
	let finding = $state<number>();

	const free = $derived(data.courses.filter((c) => !Object.values(chosen).includes(c.id)));
	/** That year's, in the order I played them as far as the dates say. */
	const from = (year?: number) =>
		free.filter((c) => c.played.year === year).sort((a, b) => newestFirst(b, a));

	function set(n: number, id?: number) {
		const { [n]: _, ...rest } = chosen;
		chosen = id ? { ...rest, [n]: id } : rest;
		finding = undefined;
	}
</script>

<GolfPage
	title="Milestones"
	note="Shown on the hole at the top of the public page"
	crumb={{ label: 'Milestones', href: '/admin/golf/milestones' }}
	current="Milestones"
	add
>
	<ul class="-mt-3">
		{#each MILESTONES as n (n)}
			{@const year = yearOf(n, years)}
			{@const c = course.get(chosen[n])}
			<li class="border-b border-rule py-3">
				<div class="flex min-h-[44px] items-center gap-x-3 max-[780px]:items-start">
					<div class="w-[96px] shrink-0 max-[780px]:w-[64px]">
						<span class="block font-mono text-[22px] leading-6 font-medium">{n}</span>
						<span class="block font-mono text-[12px] leading-[18px] text-ink-muted"
							>{year ? `in ${year}` : 'not yet'}</span
						>
					</div>
					<div
						class="flex min-w-0 flex-1 gap-x-3 gap-y-2.5 {c
							? 'items-center max-[780px]:flex-col max-[780px]:items-start'
							: 'items-center'}"
					>
						<div class="min-w-0 flex-1">
							{#if c}
								<span class="block text-[15px] leading-5">{c.name}</span>
								<span class="block text-[13px] leading-[19px] text-ink-muted"
									>{placeName(c)} · {whenPlayed(c.played)}</span
								>
							{:else}
								<span class="text-[15px] text-ink-muted">Not chosen</span>
							{/if}
						</div>
						<div class="flex gap-2">
							<button
								type="button"
								class={outline}
								aria-label="{c ? 'Change' : 'Choose'} course {n}"
								aria-expanded={finding === n}
								onclick={() => (finding = finding === n ? undefined : n)}
								>{c ? 'Change' : 'Choose'}</button
							>
							{#if c}
								<button
									type="button"
									class={outline}
									aria-label="Remove course {n}"
									onclick={() => set(n)}>Remove</button
								>
							{/if}
						</div>
					</div>
				</div>
				{#if c && year && c.played.year !== year}
					<div class="mt-2.5">
						<Notice
							>You first played this in {c.played.year}, but course {n} falls in {year} by your year counts.
							You can still save it.</Notice
						>
					</div>
				{/if}
				{#if finding === n}
					<div class="mt-2.5">
						<CourseFinder
							courses={free}
							suggested={from(year)}
							placeholder={year ? `Search all, or pick from ${year}` : undefined}
							onpick={(c) => set(n, c.id)}
							onclose={() => (finding = undefined)}
						/>
					</div>
				{/if}
			</li>
		{/each}
	</ul>
	<SaveForm
		{value}
		save="Save milestones"
		note="The years come from your yearly counts. Many older courses only have a year, so the exact course is your call."
	/>
</GolfPage>
