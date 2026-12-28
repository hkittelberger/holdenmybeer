<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { getJson } from '$lib/admin/decisions.svelte';
	import GolfPage from '$lib/admin/golf/GolfPage.svelte';
	import Notice from '$lib/admin/golf/Notice.svelte';
	import PasteCoordinates from '$lib/admin/golf/PasteCoordinates.svelte';
	import LookupSearch from '$lib/admin/LookupSearch.svelte';
	import { postJson } from '$lib/admin/post';
	import { card, field, formLabel, outline, solid } from '$lib/admin/styles';
	import type { NewPick, Pick } from '$lib/golf/highlights';
	import { COUNTRIES, STATES, fromRegionKey, placeName } from '$lib/golf/places';
	import type { CourseHit } from '$lib/golf/types';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let query = $state('');
	let added = $state<number>();
	/** until the page is left */
	let removed = $state<Pick[]>([]);
	let busy = $state(false);
	let failed = $state('');

	const find = async (q: string) =>
		(await getJson<{ results: CourseHit[] }>(`/admin/golf/search?q=${encodeURIComponent(q)}`))
			.results;

	async function add(pick: NewPick | Pick) {
		added = undefined;
		added = (await postJson<{ id: number }>('/admin/golf/wishlist/picks', { add: pick })).id;
		await invalidateAll();
	}

	/** Runs one change at a time, and says what went wrong. */
	async function change(work: () => Promise<void>) {
		if (busy) return;
		busy = true;
		failed = '';
		try {
			await work();
		} catch (e) {
			failed = `Not saved. ${(e as Error).message}`;
		}
		busy = false;
	}
	const remove = (p: Pick) =>
		change(async () => {
			await postJson('/admin/golf/wishlist/picks', { remove: p.id });
			removed = [p, ...removed];
			await invalidateAll();
		});
	const undo = (p: Pick) =>
		change(async () => {
			await add(p);
			added = undefined;
			removed = removed.filter((r) => r.id !== p.id);
		});

	// ── not in the search ──────────────────────────────────────────────────
	let byHand = $state(false);
	let hand = $state({ name: '', city: '', region: '' });
	let at = $state<{ lat: number; lng: number }>();
	const missing = $derived(
		!hand.name.trim()
			? 'Add a name.'
			: !hand.region
				? 'Pick a state or country.'
				: !at
					? 'Add the coordinates.'
					: ''
	);
	function openHand(close: () => void) {
		close();
		hand = { name: query.trim(), city: '', region: '' };
		at = undefined;
		byHand = true;
	}
	const addByHand = () =>
		change(async () => {
			const { name, city, region } = $state.snapshot(hand);
			await add({ name, city, ...fromRegionKey(region), ...$state.snapshot(at!) });
			byHand = false;
			query = '';
		});
</script>

<GolfPage
	title="Wishlist"
	note="Your own picks, next to the Top 100 on the public page"
	crumb={{ label: 'Wishlist', href: '/admin/golf/wishlist' }}
	current="Wishlist"
	add
	bare
>
	<div class="{card} mt-4">
		<LookupSearch
			label="Add a pick"
			placeholder="course name"
			working="Searching"
			id={(h) => `${h.osmType}/${h.osmId}`}
			onpick={async ({ name, city, region, country, lat, lng }) => {
				failed = '';
				await add({ name, city, region, country, lat, lng });
				byHand = false;
				query = '';
			}}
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
				{#if after === 'results'}
					<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-ink-muted">
						<p class="text-[14px]">
							Not here?
							<button
								type="button"
								class="text-copper underline underline-offset-3 max-[780px]:min-h-11"
								onclick={() => openHand(close)}>Paste coordinates</button
							>
						</p>
						<p class="text-[12px]">© OpenStreetMap contributors</p>
					</div>
				{:else}
					<button
						type="button"
						class={after === 'nothing' ? solid : outline}
						onclick={() => openHand(close)}>Paste coordinates</button
					>
				{/if}
			{/snippet}
		</LookupSearch>

		{#if byHand}
			<div class="mt-5 border-t border-rule pt-5">
				<div class="grid grid-cols-[2fr_1fr_1fr] gap-5 max-[780px]:grid-cols-1">
					<label>
						<span class={formLabel}>Course name</span>
						<input type="text" autocomplete="off" class={field} bind:value={hand.name} />
					</label>
					<label>
						<span class={formLabel}>City</span>
						<input type="text" autocomplete="off" class={field} bind:value={hand.city} />
					</label>
					<label>
						<span class={formLabel}>State or country</span>
						<select class={field} bind:value={hand.region}>
							<option value="">Pick one</option>
							<optgroup label="United States">
								{#each Object.entries(STATES) as [code, name] (code)}
									<option value="US-{code}">{name}</option>
								{/each}
							</optgroup>
							<optgroup label="Other countries">
								{#each COUNTRIES as c (c.code)}<option value={c.code}>{c.name}</option>{/each}
							</optgroup>
						</select>
					</label>
				</div>
				<div class="mt-5"><PasteCoordinates onplace={(p) => (at = p)} /></div>
				{#if at}
					<p class="mt-2 font-mono text-[12px]">Pin: {at.lat.toFixed(4)}, {at.lng.toFixed(4)}</p>
				{/if}
				<div class="mt-5 flex flex-wrap items-center gap-2.5">
					<button type="button" class={solid} disabled={!!missing || busy} onclick={addByHand}
						>Add pick</button
					>
					<button type="button" class={outline} onclick={() => (byHand = false)}>Cancel</button>
					<p class="text-[14px] text-ink-muted">{missing}</p>
				</div>
			</div>
		{/if}
	</div>

	{#if failed}<div class="mt-4"><Notice>{failed}</Notice></div>{/if}

	<p class="mt-[26px] font-mono text-[12px] text-ink-muted">
		{data.picks.length}
		{data.picks.length === 1 ? 'pick' : 'picks'}
	</p>
	{#if removed.length || data.picks.length}
		<div class="{card} mt-2">
			{#each removed as p (p.id)}
				<div
					role="status"
					class="mb-1.5 flex min-h-[52px] items-center justify-between gap-3 bg-copper-wash py-1.5 pr-2 pl-3 text-[14px]"
				>
					<span>Removed {p.name}</span>
					<button
						type="button"
						class={outline}
						aria-label="Undo: {p.name}"
						disabled={busy}
						onclick={() => undo(p)}>Undo</button
					>
				</div>
			{/each}
			<ul class="-my-2">
				{#each data.picks as p (p.id)}
					<li class="flex min-h-[59px] items-center gap-3 border-b border-rule py-2 last:border-0">
						<span class="min-w-0 flex-1">
							<span class="block text-[15px] leading-5">{p.name}</span>
							<span class="block text-[13px] leading-[19px] text-ink-muted">{placeName(p)}</span>
						</span>
						{#if p.id === added}
							<span role="status" class="font-mono text-[12px] text-copper">Added ✓</span>
						{/if}
						<button
							type="button"
							class={outline}
							aria-label="Remove {p.name}"
							disabled={busy}
							onclick={() => remove(p)}>Remove</button
						>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
</GolfPage>
