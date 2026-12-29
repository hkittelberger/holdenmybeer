<!-- What is still to play: Golf Digest's public Top 100 as a checklist, and my own picks. -->
<script lang="ts">
	import Switch from '$lib/design/Switch.svelte';
	import MetricToggle from '$lib/design/MetricToggle.svelte';
	import { placeName } from './places';
	import type { PublicList, PublicPick } from './public';

	let {
		list,
		picks,
		onMap = $bindable()
	}: {
		list: PublicList | null;
		picks: PublicPick[];
		/** its pins are on the map */
		onMap: boolean;
	} = $props();

	// Golf Digest keeps its newest list at one address.
	const SOURCE =
		'https://www.golfdigest.com/story/americas-100-greatest-public-golf-courses-ranking';
	const TOP = 'Top 100 public';
	const MINE = 'My picks';

	let tab = $state(TOP);
	const isTop = $derived(list !== null && tab === TOP);

	const played = $derived(list?.courses.filter((c) => c.slug).length ?? 0);
	/** 25 at a time: a column each on wide screens, a button each on phones */
	const parts = $derived(
		Array.from({ length: Math.ceil((list?.courses.length ?? 0) / 25) }, (_, i) =>
			(list?.courses ?? []).slice(i * 25, (i + 1) * 25)
		)
	);
	let part = $state(0);
</script>

{#if list || picks.length}
	<div class="mb-[22px] flex flex-wrap items-center justify-between gap-x-6 max-[780px]:mb-1.5">
		{#if list}
			<MetricToggle options={[TOP, MINE]} tall name="Wishlist to show" bind:value={tab} />
		{/if}
		<Switch label="Show wishlist on the map" bind:checked={onMap}>
			<span aria-hidden="true" class="size-2.5 rounded-full border-[1.5px] border-ink bg-raised"
			></span>
		</Switch>
	</div>
{/if}

{#if isTop && list}
	<div class="mat bg-paper">
		<div class="mb-3.5 flex flex-wrap items-center gap-x-4 gap-y-2 max-[780px]:mb-3">
			<p class="font-mono text-[20px] leading-6 whitespace-nowrap text-ink max-[780px]:text-[15px]">
				<b class="font-medium">{played}</b>
				<span class="text-ink-muted">of {list.courses.length} played</span>
			</p>
			<span
				aria-hidden="true"
				class="h-[7px] max-w-[260px] flex-1 overflow-hidden rounded-full bg-border-disabled"
			>
				<span
					class="block h-full rounded-full bg-mark"
					style="width:{(played / list.courses.length) * 100}%"
				></span>
			</span>
			<p
				class="font-mono text-[12px] leading-[17px] text-ink-muted max-[780px]:w-full min-[780px]:ml-auto"
			>
				Ranked by Golf Digest:
				<a href={SOURCE} class="underline underline-offset-[3px] hover:text-copper"
					>100 Greatest Public Courses, {list.edition}</a
				>
			</p>
		</div>

		<div
			role="group"
			aria-label="Part of the list"
			class="mb-1.5 flex overflow-hidden rounded-sm border border-border-strong min-[780px]:hidden"
		>
			{#each parts as p, i (i)}
				<button
					type="button"
					aria-pressed={part === i}
					onclick={() => (part = i)}
					class="h-11 flex-1 font-mono text-[12px] not-first:border-l not-first:border-border-strong focus-visible:-outline-offset-2 {part ===
					i
						? 'bg-copper text-copper-text'
						: 'bg-field text-ink-muted hover:text-copper'}">{p[0].rank}–{p.at(-1)?.rank}</button
				>
			{/each}
		</div>

		<!-- Two pairs of columns, so ranks 1 to 50 stay together on tablets. -->
		<div class="grid gap-x-6 min-[780px]:grid-cols-2 min-[780px]:border-t min-[780px]:border-ink">
			{#each [0, 2] as pair (pair)}
				<div class="grid content-start gap-x-6 min-[1180px]:grid-cols-2">
					{#each parts.slice(pair, pair + 2) as p, i (i)}
						<ol class={part === pair + i ? '' : 'max-[780px]:hidden'}>
							{#each p as c (c.rank)}
								<li
									class="flex min-h-[33px] items-center gap-[9px] border-b border-rule py-1.5 pr-[9px] pl-1.5 text-[14px] leading-[19px] max-[780px]:min-h-11 max-[780px]:text-[15px] {c.slug
										? 'bg-rough font-semibold text-ink'
										: 'text-ink-muted'}"
								>
									<span
										class="w-6 shrink-0 text-right font-mono text-[12px] leading-4 {c.slug
											? ''
											: 'text-ink-faint'}">{c.rank}</span
									>
									{@render ring(c.slug !== null)}
									<span class="min-w-0 flex-1"
										>{c.name}{#if c.slug}<span class="sr-only">, played</span>{/if}</span
									>
									<span class="font-mono text-[12px] leading-4 font-normal text-ink-faint"
										>{c.region}</span
									>
								</li>
							{/each}
						</ol>
					{/each}
				</div>
			{/each}
		</div>
	</div>
{:else if picks.length}
	<ul class="mat border-t border-ink bg-paper">
		{#each picks as p, i (i)}
			<li
				class="grid min-h-14 grid-cols-[16px_minmax(0,1fr)] items-center gap-x-4 px-3 py-2 even:bg-zebra min-[780px]:grid-cols-[16px_minmax(0,11fr)_minmax(0,12fr)]"
			>
				<span class="max-[780px]:row-span-2">{@render ring(false)}</span>
				<span
					class="u-caps font-display text-[15px] leading-[19px] font-semibold tracking-[0.02em] text-ink"
					style="font-variation-settings:'wdth' 112">{p.name}</span
				>
				<span class="text-[14px] leading-[19px] text-ink-muted max-[780px]:col-start-2"
					>{placeName(p)}</span
				>
			</li>
		{/each}
	</ul>
{:else}
	<div class="mat bg-paper">
		<div class="rounded-[3px] border border-dashed border-border-strong px-6 py-14 text-center">
			<p class="u-caps font-mono text-[11px] tracking-[0.16em] text-ink-faint">{MINE}</p>
			<h3 class="u-caps mt-2 font-display text-2xl leading-7 font-bold text-ink">
				Still being picked
			</h3>
			<p class="mx-auto mt-2 max-w-[420px] text-[15px] leading-[22px] text-ink-muted">
				The courses I most want to play go here.
			</p>
		</div>
	</div>
{/if}

{#snippet ring(done: boolean)}
	<svg aria-hidden="true" viewBox="0 0 16 16" class="size-4 shrink-0">
		{#if done}
			<circle cx="8" cy="8" r="7" class="fill-mark" />
			<path d="M4.8 8.2l2.2 2.2 4.2-4.6" fill="none" class="stroke-raised" stroke-width="1.7" />
		{:else}
			<circle cx="8" cy="8" r="4.75" fill="none" class="stroke-ink-faint" stroke-width="1.5" />
		{/if}
	</svg>
{/snippet}
