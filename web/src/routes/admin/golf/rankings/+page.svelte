<script lang="ts">
	import { tick } from 'svelte';
	import { beforeNavigate, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import GolfPage from '$lib/admin/golf/GolfPage.svelte';
	import Notice from '$lib/admin/golf/Notice.svelte';
	import RankingMatch from '$lib/admin/golf/RankingMatch.svelte';
	import WishlistPlaces from '$lib/admin/golf/WishlistPlaces.svelte';
	import { card, field, formLabel, outline, solid } from '$lib/admin/styles';
	import MetricToggle from '$lib/design/MetricToggle.svelte';
	import {
		LENGTH,
		LISTS,
		maybeReplaced,
		nextEdition,
		readList,
		startYear,
		type List
	} from '$lib/golf/rankings';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const titles = Object.values(LISTS).map((l) => l.short);
	let pick = $state(LISTS.public.short);
	const list = $derived<List>(pick === LISTS.public.short ? 'public' : 'overall');
	const newest = $derived(data.editions.find((e) => e.list === list && e.newest));

	/** the usual next one, until something else is typed */
	const expected = $derived(newest ? nextEdition(newest.startYear) : '');
	let typed = $state<string>();
	const edition = $derived((typed ?? expected).trim());

	let text = $state('');
	const reading = $derived(readList(text));
	const read = $derived(reading.ranked.length);

	const ranks = (all: number[]) =>
		all.length > 12 ? `${all.slice(0, 12).join(', ')} and ${all.length - 12} more` : all.join(', ');
	const problems = $derived(
		!text.trim()
			? []
			: [
					!read && 'No ranks found. Each course needs its rank, like “10. Erin Hills, WI”.',
					read && reading.missing.length && `Missing: ${ranks(reading.missing)}.`,
					reading.repeated.length && `There more than once: ${ranks(reading.repeated)}.`,
					reading.placeless.length && `No state: ${ranks(reading.placeless)}.`
				].filter((p) => typeof p === 'string')
	);
	const there = $derived(data.editions.some((e) => e.list === list && e.edition === edition));
	const stop = $derived(
		startYear(edition) === null
			? 'Write the edition like 2027-28.'
			: there
				? `${pick} ${edition} is here already. To enter it again, open it and delete it first.`
				: read < LENGTH || problems.length
					? `All ${LENGTH} have to be read first.`
					: ''
	);

	let matching = $state(false);
	let saved = $state('');
	async function show(step: boolean) {
		matching = step;
		await tick();
		scrollTo({ top: 0 });
	}

	const afterSaving = $derived.by(() => {
		const year = startYear(edition) ?? 0;
		if (!newest) return `When you save, ${edition} goes on the site.`;
		return year > newest.startYear
			? `When you save, ${edition} goes on the site and ${newest.edition} is kept.`
			: `When you save, ${edition} is kept and ${newest.edition} stays on the site.`;
	});

	beforeNavigate((nav) => {
		// while matching, that part asks
		if (matching || !text.trim()) return;
		if (nav.willUnload || !confirm('Leave without saving the pasted list?')) nav.cancel();
	});

	const heading = 'u-caps mt-10 font-display text-[26px] leading-[30px] font-bold';
	const wide = "font-variation-settings:'wdth' 116";
</script>

{#snippet back()}
	<button
		type="button"
		class="text-copper underline underline-offset-3 max-[780px]:min-h-11"
		onclick={() => show(false)}>← Back to the pasted list</button
	>
{/snippet}

<GolfPage
	title={matching ? `${pick}, ${edition}` : 'Rankings'}
	note={matching ? `${read} courses read` : 'Golf Digest lists, matched to your courses'}
	crumb={{ label: 'Rankings', href: '/admin/golf/rankings' }}
	current="Rankings"
	above={matching ? back : undefined}
	add
	bare
>
	{#if matching}
		<RankingMatch
			ranked={reading.ranked}
			mine={data.courses}
			known={data.known}
			action="/admin/golf/rankings"
			payload={(matches) => ({ list, edition, ranked: reading.ranked, matches })}
			save="Save edition"
			note={afterSaving}
			onsaved={async () => {
				saved = `${pick} ${edition}`;
				await invalidateAll();
				text = '';
				typed = undefined;
				await show(false);
			}}
		/>
	{:else}
		{#if saved || page.state.deleted}
			<p
				role="status"
				class="mt-4 rounded-sm border border-mark bg-rough px-3.5 py-3 text-[15px] font-semibold"
			>
				{saved ? `Saved ✓ ${saved}` : `Deleted ${page.state.deleted}`}
			</p>
		{/if}
		{#each maybeReplaced( data.editions.filter((e) => e.newest), new Date().getFullYear() ) as line (line)}
			<div class="mt-4"><Notice>{line}</Notice></div>
		{/each}

		<div class="{card} mt-4">
			{#if data.editions.length}
				<ul>
					{#each data.editions as e (e.id)}
						<li
							class="flex min-h-[57px] items-center gap-x-4 border-b border-rule py-2 max-[780px]:min-h-[71px] max-[780px]:gap-x-2.5"
						>
							<span
								class="grid min-w-0 flex-1 grid-cols-[2.5fr_1fr_1fr] items-center max-[780px]:block"
							>
								<span class="block text-[15px] leading-5">{LISTS[e.list].title}</span>
								<span class="font-mono text-[14px] max-[780px]:mr-1.5 max-[780px]:text-[12px]"
									>{e.edition}</span
								>
								<span class="text-[14px] max-[780px]:font-mono max-[780px]:text-[12px]"
									><span class="min-[780.02px]:hidden">·&nbsp;</span>{e.played} played</span
								>
							</span>
							<span
								class="text-right font-mono text-[12px] min-[780.02px]:w-[90px] {e.newest
									? 'font-semibold text-copper'
									: 'text-ink-muted'}">{e.newest ? 'On the site' : 'Kept'}</span
							>
							<a
								href="/admin/golf/rankings/{e.id}"
								aria-label="Open {LISTS[e.list].title}, {e.edition}"
								class="{outline} inline-flex items-center">Open</a
							>
						</li>
					{/each}
				</ul>
				<p class="mt-3.5 text-[14px] leading-5 text-ink-muted">
					Best and Former badges come from every edition here, so older ones are never overwritten.
				</p>
			{:else}
				<p class="text-[15px]">No lists yet. Paste the first one below.</p>
			{/if}
		</div>

		{#if data.wanted.length}
			<h2 class={heading} style={wide}>Wishlist positions</h2>
			<p class="mt-1 font-mono text-[12px] tracking-[0.02em] text-ink-muted">
				For the pins of courses on the newest lists
			</p>
			<WishlistPlaces wanted={data.wanted} />
		{/if}

		<h2 class={heading} style={wide}>Enter a new edition</h2>
		<div class="{card} mt-4">
			<div class="grid grid-cols-2 gap-5 max-[780px]:grid-cols-1">
				<div>
					<span class={formLabel}>List</span>
					<MetricToggle options={titles} bind:value={pick} name="List" tall />
				</div>
				<label>
					<span class={formLabel}>Edition</span>
					<input
						type="text"
						autocomplete="off"
						placeholder="2025-26"
						class="{field} max-w-[180px] font-mono"
						bind:value={() => typed ?? expected, (v) => (typed = v)}
					/>
				</label>
			</div>
			<label class="mt-5 block">
				<span class={formLabel}>
					<span>Paste the list</span>
					<span class="tracking-normal normal-case">{read} of {LENGTH} read</span>
				</span>
				<textarea
					rows="8"
					class="{field} font-mono leading-[21px]"
					placeholder="1. Course name, City, ST"
					bind:value={text}></textarea>
			</label>
			<p class="mt-1.5 text-[13px] leading-[18px] text-ink-muted">
				One course on each line, starting with its rank. Text copied from Golf Digest’s page works
				too.
			</p>
			{#if problems.length}
				<div class="mt-3.5">
					<Notice
						>{#each problems as p (p)}<p>{p}</p>{/each}</Notice
					>
				</div>
			{/if}
			{#if read}
				<h3 class="{formLabel} mt-5">What was read</h3>
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<ol
					tabindex="0"
					aria-label="What was read"
					class="max-h-[294px] overflow-y-auto rounded-sm border border-border text-[14px] leading-5"
				>
					{#each reading.ranked as r (r.rank)}
						<li class="flex gap-3 border-b border-rule px-3 py-1 last:border-0">
							<span class="w-7 shrink-0 font-mono text-[13px] text-ink-muted">{r.rank}</span>
							<span class="min-w-0 flex-1">{r.name}</span>
							<span class="text-right {r.region ? 'text-ink-muted' : 'text-copper'}"
								>{[r.city, r.region || 'no state'].filter(Boolean).join(', ')}</span
							>
						</li>
					{/each}
				</ol>
			{/if}
			<div class="mt-5 flex items-center gap-3.5 max-[780px]:flex-col max-[780px]:items-stretch">
				<button
					type="button"
					class={solid}
					disabled={!!stop}
					onclick={() => {
						saved = '';
						show(true);
					}}>Match to my courses</button
				>
				{#if text.trim() && stop}<p class="text-[14px] text-ink-muted">{stop}</p>{/if}
			</div>
		</div>
	{/if}
</GolfPage>
