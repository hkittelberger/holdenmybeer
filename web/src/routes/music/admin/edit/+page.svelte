<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import DecisionList from '$lib/admin/DecisionList.svelte';
	import EditionTools from '$lib/admin/EditionTools.svelte';
	import RatingForm from '$lib/admin/RatingForm.svelte';
	import SaveButton from '$lib/admin/SaveButton.svelte';
	import ReviewList from '$lib/admin/ReviewList.svelte';
	import SongFinder from '$lib/admin/SongFinder.svelte';
	import { DecisionQueue } from '$lib/admin/decisions.svelte';
	import Sleeve from '$lib/design/Sleeve.svelte';
	import Seo from '$lib/components/Seo.svelte';
	import Breadcrumbs from '$lib/components/Breadcrumbs.svelte';
	import { rate } from '$lib/design/tokens';
	import type { ReviewRecord } from '$lib/review-types';
	import type { PageProps } from './$types';

	type FormMsg = {
		scope?: string;
		saved?: boolean;
		error?: string;
		warnings?: string[];
	};

	let { data, form }: PageProps = $props();

	// song and edition decisions, saved one batch at a time
	const queue = new DecisionQueue();

	// ── add / edit an album ────────────────────────────────────────────────
	let ratingForm: RatingForm;
	// "Rate this album" in an album popup links here with the album's id
	onMount(() => {
		const id = page.url.searchParams.get('album');
		if (id) ratingForm.open(id);
	});
	function editRecord(r: ReviewRecord) {
		ratingForm.edit(r);
		document.getElementById('album-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}
	/** what one review is called in lists: "Mezmerize + Hypnotize" */
	const nameOf = (r: ReviewRecord) =>
		r.albums
			.filter((a) => a.role !== 'edition')
			.map((a) => a.name)
			.join(' + ');
	const plain = (a: { id: string }) => ({ id: a.id, accent_1: null, accent_2: null });
	const recordById = $derived(new Map(data.records.map((r) => [String(r.id), r])));

	// ── top five wheel ────────────────────────────────────────────────────
	const wheelFromData = () => {
		const slots = ['', '', '', '', ''];
		for (const r of data.records) {
			if (r.showcase_rank && r.showcase_rank >= 1 && r.showcase_rank <= 5) {
				slots[r.showcase_rank - 1] = String(r.id);
			}
		}
		return slots;
	};
	let slots = $state<string[]>(wheelFromData());
	// re-seed whenever the server data changes (after a save)
	let lastRatedSig = $state('');
	$effect(() => {
		const sig = data.records.map((r) => `${r.id}:${r.showcase_rank}`).join('|');
		if (sig !== lastRatedSig) {
			lastRatedSig = sig;
			slots = wheelFromData();
		}
	});

	const recordOptions = $derived(
		[...data.records].sort((a, b) => nameOf(a).localeCompare(nameOf(b)))
	);
	const frontRecord = $derived(recordById.get(slots[0]));

	function moveSlot(i: number, dir: -1 | 1) {
		const j = i + dir;
		if (j < 0 || j >= slots.length) return;
		const next = [...slots];
		[next[i], next[j]] = [next[j], next[i]];
		slots = next;
	}

	// ── yearly playlists ──────────────────────────────────────────────────
	// svelte-ignore state_referenced_locally -- re-seeded from data by the $effect below
	let links = $state(data.playlists.map((p) => ({ ...p })));
	// ── spotify profile ──────────────────────────────────────────────────
	// svelte-ignore state_referenced_locally
	let profileUrl = $state(data.spotifyProfileUrl);

	// after any save, `use:enhance` reloads `data` — pull the persisted values
	// back into the editable state so the fields reflect what's actually stored
	let lastCfgSig = $state('');
	$effect(() => {
		const sig = JSON.stringify(data.playlists) + '|' + data.spotifyProfileUrl;
		if (sig !== lastCfgSig) {
			lastCfgSig = sig;
			links = data.playlists.map((p) => ({ ...p }));
			profileUrl = data.spotifyProfileUrl;
		}
	});

	const msg = (scope: string): FormMsg | null => {
		const f = form as FormMsg | null;
		return f && f.scope === scope && !busy[scope] ? f : null;
	};

	// keep the bound form fields intact after a save (don't native-reset)
	let busy = $state<Record<string, boolean>>({});
	const keepValues = (scope: string) => () => {
		busy[scope] = true;
		return async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => {
			try {
				await update({ reset: false });
			} finally {
				busy[scope] = false;
			}
		};
	};
</script>

<Seo title="Curator Tools" description="Private curator tools." path="/music/admin/edit" noindex />
<Breadcrumbs
	items={[
		{ label: 'Home', href: '/' },
		{ label: 'Music', href: '/music' },
		{ label: 'Admin', href: '/music/admin' },
		{ label: 'Curator Tools', href: '/music/admin/edit' }
	]}
/>

<div class="mx-auto max-w-[920px] px-[22px] py-10">
	<!-- admin mode bar -->
	<div
		class="flex flex-wrap items-center justify-between gap-3 rounded-[3px] border border-ink bg-ink px-4 py-3 text-paper"
	>
		<span class="u-caps font-mono text-[10px] tracking-[0.16em]"
			>Curator tools · writes to the live index</span
		>
		<form method="POST" action="/music/admin?/logout" use:enhance>
			<button
				class="u-caps rounded-sm border border-ink-faint px-3 py-1.5 font-mono text-[10px] tracking-[0.12em] hover:border-copper-light hover:text-copper-light"
			>
				Lock
			</button>
		</form>
	</div>

	<!-- ══ add / edit an album ══════════════════════════════════════════ -->
	<h2
		class="u-caps mt-8 font-display text-[26px] font-bold"
		style="font-variation-settings:'wdth' 116"
	>
		Add / edit an album
	</h2>
	<p class="u-caps font-mono text-[10px] tracking-[0.1em] text-ink-faint">
		Step 1 — look up. Step 2 — rate.
	</p>

	<RatingForm bind:this={ratingForm} />

	{#if data.records.length}
		<details class="mt-3 rounded-[3px] border border-border bg-raised">
			<summary
				class="u-caps cursor-pointer px-4 py-3 font-mono text-[10px] tracking-[0.12em] text-ink-faint"
			>
				Or edit one of the {data.records.length} reviews already filed
			</summary>
			<ul class="max-h-64 overflow-y-auto border-t border-rule">
				{#each recordOptions as r (r.id)}
					{@const a = r.albums[0]}
					<li>
						<button
							type="button"
							onclick={() => editRecord(r)}
							class="flex w-full items-center gap-3 border-b border-rule px-4 py-2 text-left last:border-0 hover:bg-rowhover"
						>
							<span class="h-8 w-8 shrink-0 overflow-hidden rounded-[2px]">
								{#if a.cover_url}
									<img
										src={a.cover_url}
										alt="{a.name} by {a.artist} — album cover"
										class="h-full w-full object-cover"
									/>
								{:else}
									<Sleeve album={plain(a)} />
								{/if}
							</span>
							<span class="min-w-0 flex-1">
								<span class="block truncate text-[13px]">{nameOf(r)}</span>
								<span class="block truncate text-[11px] text-ink-faint">{a.artist}</span>
							</span>
							<span class="font-mono text-[12px] text-ink-muted">{rate(r.rating)}</span>
						</button>
					</li>
				{/each}
			</ul>
		</details>
	{/if}

	<!-- ══ top five wheel ══════════════════════════════════════════════ -->
	<h2
		class="u-caps mt-10 font-display text-[26px] font-bold"
		style="font-variation-settings:'wdth' 116"
	>
		Top five wheel
	</h2>
	<p class="u-caps font-mono text-[10px] tracking-[0.1em] text-ink-faint">
		Position 1 sits at the front of the library carousel
	</p>

	<form
		method="POST"
		action="?/saveWheel"
		use:enhance={keepValues('wheel')}
		class="mt-4 rounded-[3px] border border-border bg-raised px-5 py-2.5"
	>
		{#each slots as slot, i (i)}
			{@const record = recordById.get(slot)}
			{@const al = record?.albums[0]}
			<div class="flex flex-wrap items-center gap-3 border-b border-rule py-3 last:border-0">
				<span class="w-5 font-mono text-[14px] text-copper">{i + 1}</span>
				<span class="h-9 w-9 shrink-0 overflow-hidden rounded-[2px]">
					{#if al?.cover_url}
						<img
							src={al.cover_url}
							alt="{al.name} by {al.artist} — album cover"
							class="h-full w-full object-cover"
						/>
					{:else if al}
						<Sleeve album={plain(al)} />
					{:else}
						<span class="block h-full w-full bg-sunken"></span>
					{/if}
				</span>
				<select
					name="slot{i}"
					bind:value={slots[i]}
					aria-label="Wheel position {i + 1}"
					class="field flex-1 basis-[240px] rounded-sm border border-border-strong bg-field px-2.5 py-2 text-[13px]"
				>
					<option value="">— empty —</option>
					{#each recordOptions as r (r.id)}
						<option value={String(r.id)}>{nameOf(r)} — {r.albums[0].artist}</option>
					{/each}
				</select>
				<span class="w-9 text-right font-mono text-[13px] text-ink-muted"
					>{record ? rate(record.rating) : ''}</span
				>
				<div class="flex gap-1.5">
					<button
						type="button"
						onclick={() => moveSlot(i, -1)}
						disabled={i === 0}
						aria-label="Move up"
						class="grid size-8 place-items-center rounded-sm border border-border-strong hover:border-copper hover:text-copper disabled:opacity-40 disabled:hover:border-border-strong disabled:hover:text-inherit"
						>↑</button
					>
					<button
						type="button"
						onclick={() => moveSlot(i, 1)}
						disabled={i === slots.length - 1}
						aria-label="Move down"
						class="grid size-8 place-items-center rounded-sm border border-border-strong hover:border-copper hover:text-copper disabled:opacity-40 disabled:hover:border-border-strong disabled:hover:text-inherit"
						>↓</button
					>
				</div>
			</div>
		{/each}
		<div class="flex flex-wrap items-center justify-between gap-3 py-3">
			<span class="u-caps font-mono text-[10px] tracking-[0.1em] text-ink-faint"
				>Front of wheel: {frontRecord ? nameOf(frontRecord) : '—'}</span
			>
			<div class="flex items-center gap-3">
				{#if msg('wheel')?.saved}
					<span class="u-caps font-mono text-[10px] tracking-[0.1em] text-copper">Saved ✓</span>
				{:else if msg('wheel')?.error}
					<span class="font-mono text-[10px] tracking-[0.1em] text-copper"
						>{msg('wheel')?.error}</span
					>
				{/if}
				<button
					type="button"
					onclick={() => (slots = wheelFromData())}
					class="u-caps rounded-sm border border-border-strong px-3 py-1.5 font-mono text-[10px] tracking-[0.1em] hover:border-copper hover:text-copper"
				>
					Reset
				</button>
				<SaveButton label="Save order" busy={busy.wheel} />
			</div>
		</div>
	</form>

	<!-- ══ songs and editions ═════════════════════════════════════════ -->
	<p class="mt-10 border-t border-rule pt-5 text-[13px] text-ink-muted">
		Songs are merged across releases automatically. Your decisions below apply right away; the
		charts update on the next hourly run.
	</p>
	<ReviewList reviews={data.reviews} {queue} />
	<SongFinder {queue} />
	<EditionTools {queue} />
	<DecisionList decisions={data.decisions} {queue} />

	<!-- ══ yearly playlist links ══════════════════════════════════════ -->
	<h2
		class="u-caps mt-10 font-display text-[26px] font-bold"
		style="font-variation-settings:'wdth' 116"
	>
		Yearly playlist links
	</h2>
	<p class="u-caps font-mono text-[10px] tracking-[0.1em] text-ink-faint">
		Empty field = Stats page shows the "no playlist linked" state
	</p>

	<form
		method="POST"
		action="?/savePlaylists"
		use:enhance={keepValues('playlists')}
		class="mt-4 rounded-[3px] border border-border bg-raised px-5 py-2.5"
	>
		{#each links as link (link.year)}
			<div class="flex flex-wrap items-center gap-3 border-b border-rule py-3 last:border-0">
				<span class="w-12 font-mono text-[14px]">{link.year}</span>
				<input
					type="text"
					name="url_{link.year}"
					bind:value={link.url}
					placeholder="https://open.spotify.com/playlist/…"
					class="field flex-1 basis-[260px] rounded-sm border border-border-strong bg-field px-2.5 py-2 font-mono text-[12px]"
				/>
				<span
					class="u-caps font-mono text-[9px] tracking-[0.12em] {link.url.trim()
						? 'text-copper'
						: 'text-ink-faintest'}"
				>
					{link.url.trim() ? 'Linked' : 'No playlist'}
				</span>
				<button
					type="button"
					onclick={() => (link.url = '')}
					class="u-caps rounded-sm border border-border-strong px-2.5 py-1.5 font-mono text-[10px] tracking-[0.1em] hover:border-copper hover:text-copper"
				>
					Clear
				</button>
			</div>
		{/each}
		{#if msg('playlists')?.warnings?.length}
			<ul class="py-2 font-mono text-[10px] text-copper">
				{#each msg('playlists')?.warnings ?? [] as w (w)}<li>· {w}</li>{/each}
			</ul>
		{/if}
		<div class="flex items-center justify-end gap-3 py-3">
			{#if msg('playlists')?.saved}
				<span class="u-caps font-mono text-[10px] tracking-[0.1em] text-copper">
					Saved ✓{#if !msg('playlists')?.warnings?.length}
						· tracklists pulled from Spotify{/if}
				</span>
			{:else if msg('playlists')?.error}
				<span class="font-mono text-[10px] tracking-[0.1em] text-copper"
					>{msg('playlists')?.error}</span
				>
			{/if}
			<SaveButton label="Save links" busy={busy.playlists} />
		</div>
	</form>

	<!-- ══ spotify profile ═══════════════════════════════════════════ -->
	<h2
		class="u-caps mt-10 font-display text-[26px] font-bold"
		style="font-variation-settings:'wdth' 116"
	>
		Spotify profile
	</h2>
	<p class="u-caps font-mono text-[10px] tracking-[0.1em] text-ink-faint">
		Shown as the "open profile" link on the Stats page
	</p>

	<form
		method="POST"
		action="?/saveProfile"
		use:enhance={keepValues('profile')}
		class="mt-4 flex flex-wrap items-end gap-3 rounded-[3px] border border-border bg-raised p-5"
	>
		<label class="block flex-1 basis-[320px]">
			<span class="u-caps mb-1.5 block font-mono text-[9px] tracking-[0.14em] text-ink-faint"
				>Profile URL</span
			>
			<input
				type="text"
				name="spotify_profile_url"
				bind:value={profileUrl}
				placeholder="https://open.spotify.com/user/…"
				class="field w-full rounded-sm border border-border-strong bg-field px-3 py-2.5 font-mono text-[12px]"
			/>
		</label>
		<SaveButton label="Save" busy={busy.profile} />
		{#if msg('profile')?.saved}
			<span class="u-caps font-mono text-[10px] tracking-[0.1em] text-copper">Saved ✓</span>
		{:else if msg('profile')?.error}
			<span class="font-mono text-[10px] tracking-[0.1em] text-copper">{msg('profile')?.error}</span
			>
		{/if}
	</form>

	<p class="mt-6 text-[13px] text-ink-muted">
		<a class="text-copper underline underline-offset-4" href="/music">← Back to the catalogue</a>
	</p>
</div>

<!-- always in view: the button that was pressed may have scrolled away -->
<div
	role="status"
	class="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4"
>
	{#if queue.error}
		<div
			class="pointer-events-auto flex max-w-[560px] items-center gap-4 rounded-[3px] border border-copper bg-raised px-4 py-3 text-[13px] shadow-[0_8px_24px_rgba(24,32,26,.18)]"
		>
			<p>Not saved. {queue.error}</p>
			<button
				type="button"
				onclick={() => (queue.error = '')}
				class="u-caps font-mono text-[10px] tracking-[0.1em] text-copper">Dismiss</button
			>
		</div>
	{:else if queue.busy}
		<p
			class="rounded-[3px] bg-ink px-4 py-3 text-[13px] text-paper shadow-[0_8px_24px_rgba(24,32,26,.18)]"
		>
			Saving and regrouping songs. This takes a few seconds, and you can keep going.
		</p>
	{/if}
</div>
