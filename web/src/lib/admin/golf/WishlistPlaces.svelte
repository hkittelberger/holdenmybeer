<script lang="ts">
	import { onDestroy } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { postJson } from '$lib/admin/post';
	import Spinner from '$lib/admin/Spinner.svelte';
	import { card, outline, solid } from '$lib/admin/styles';
	import type { Wanted } from '$lib/server/golf-rankings';
	import Notice from './Notice.svelte';
	import PasteCoordinates from './PasteCoordinates.svelte';

	let { wanted }: { wanted: Wanted[] } = $props();

	const placed = $derived(wanted.filter((w) => w.lat !== null));
	const todo = $derived(wanted.filter((w) => w.lat === null && !w.checked));
	const lost = $derived(wanted.filter((w) => w.lat === null && w.checked));

	/** the map only shows the public list */
	const missing = $derived(wanted.filter((w) => w.list === 'public' && w.lat === null).length);

	let finding = $state(false);
	let stopping = $state(false);
	let left = $state(0);
	let start = $state(0);
	/** in this run, before the page has loaded them */
	let found = $state(0);
	let last = $state('');
	let failed = $state('');
	let changing = $state('');

	const send = (body: object) =>
		postJson<{ next: { name: string; found: string | null; left: number } | null }>(
			'/admin/golf/rankings/positions',
			body
		);

	/** One course a request: stopping, or closing the page, loses nothing. */
	async function find() {
		finding = true;
		stopping = false;
		failed = last = '';
		left = start = todo.length;
		try {
			while (left && !stopping) {
				const { next } = await send({});
				if (!next) break;
				left = next.left;
				if (next.found) found++;
				last = next.found ? `${next.name}: found` : `${next.name}: not found`;
			}
		} catch (e) {
			failed = `${(e as Error).message} The ones found so far are kept.`;
		}
		if (gone) return;
		await invalidateAll();
		found = 0;
		finding = false;
	}
	let gone = false;
	onDestroy(() => (gone = stopping = true));

	async function place(w: Wanted, at: { lat: number; lng: number }) {
		failed = '';
		try {
			await send({ key: w.key, ...at });
			changing = '';
			await invalidateAll();
		} catch (e) {
			failed = `Not saved. ${(e as Error).message}`;
		}
	}

	const where = (w: Wanted) => `${w.city ? `${w.city}, ` : ''}${w.region}`;
</script>

{#snippet name(w: Wanted)}
	<span class="block text-[15px] leading-5">{w.name}</span>
	<span class="block text-[13px] leading-[19px] text-ink-muted"
		>{where(w)} · {w.list === 'public' ? 'Public' : 'All courses'} #{w.rank}</span
	>
{/snippet}

<div class="{card} mt-4">
	<p class="text-[15px]">
		{placed.length + found} of {wanted.length} courses you haven’t played have a position.
		{#if missing && !finding}
			{missing} of the Top 100 public {missing === 1 ? 'is' : 'are'} missing from the public map.
		{/if}
	</p>
	{#if finding}
		<div class="mt-3">
			<div
				role="progressbar"
				aria-label="Looked up"
				aria-valuemin={0}
				aria-valuemax={start}
				aria-valuenow={start - left}
				class="h-1.5 overflow-hidden rounded-sm bg-rule"
			>
				<div class="h-full bg-copper" style:width="{((start - left) / start) * 100}%"></div>
			</div>
			<div class="mt-2 flex items-center gap-3">
				<button
					type="button"
					class="{outline} inline-flex items-center gap-2"
					disabled={stopping}
					onclick={() => (stopping = true)}
				>
					<Spinner />{stopping ? 'Stopping…' : 'Stop'}
				</button>
				<p role="status" class="text-[13px] text-ink-muted">{left} left. {last}</p>
			</div>
		</div>
	{:else if todo.length}
		<button type="button" class="{solid} mt-3" onclick={find}>Find positions</button>
		<p class="mt-2 text-[13px] leading-[18px] text-ink-muted">
			{todo.length} to look up, a few seconds each. You can stop and carry on later.
		</p>
	{/if}
	{#if failed}<div class="mt-3"><Notice>{failed}</Notice></div>{/if}

	{#if lost.length}
		<h3 class="mt-5 text-[15px] font-semibold">Not found: {lost.length}</h3>
		<ul class="mt-1">
			{#each lost as w (w.key)}
				<li
					class="grid grid-cols-2 items-start gap-x-5 gap-y-2 border-t border-rule py-3.5 max-[780px]:grid-cols-1"
				>
					<div>{@render name(w)}</div>
					<PasteCoordinates onplace={(at) => place(w, at)} />
				</li>
			{/each}
		</ul>
	{/if}

	{#if placed.length}
		<details class="group mt-5 border-t border-rule">
			<summary
				class="flex min-h-11 cursor-pointer list-none items-center gap-3 pt-1 text-[15px] hover:text-copper [&::-webkit-details-marker]:hidden"
			>
				<span aria-hidden="true" class="text-[10px] text-copper group-open:rotate-90">▸</span>
				<span class="flex-1">With a position</span>
				<span class="font-mono text-[14px]">{placed.length}</span>
			</summary>
			<ul>
				{#each placed as w (w.key)}
					<li class="border-t border-rule py-2">
						<div class="flex items-center gap-3">
							<div class="min-w-0 flex-1">{@render name(w)}</div>
							<a
								href="https://www.google.com/maps/search/?api=1&query={w.lat},{w.lng}"
								target="_blank"
								rel="noreferrer"
								aria-label="Map: {w.name}"
								class="inline-flex items-center text-[14px] text-copper underline underline-offset-3 max-[780px]:min-h-11"
								>Map</a
							>
							<button
								type="button"
								class={outline}
								aria-label="Change: {w.name}"
								aria-expanded={changing === w.key}
								onclick={() => (changing = changing === w.key ? '' : w.key)}>Change</button
							>
						</div>
						{#if changing === w.key}
							<div class="mt-2 mb-1"><PasteCoordinates onplace={(at) => place(w, at)} /></div>
						{/if}
					</li>
				{/each}
			</ul>
		</details>
		<p class="mt-2 text-[12px] text-ink-muted">Positions © OpenStreetMap contributors</p>
	{/if}
</div>
