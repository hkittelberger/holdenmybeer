<script lang="ts">
	import { rate } from '$lib/design/tokens';
	import type { AlbumChoice, EditionFamily } from '$lib/song-tools';
	import type { AlbumSearchHit } from '$lib/spotify-types';
	import { getJson, plural, type DecisionQueue } from './decisions.svelte';
	import { field, label, outline, panel, pendingNote, solid } from './styles';
	import Thumb from './Thumb.svelte';
	import ToolHeading from './ToolHeading.svelte';

	let { queue }: { queue: DecisionQueue } = $props();

	// ── pick an album ──
	let query = $state('');
	let found = $state<AlbumChoice[]>([]);
	let failed = $state('');
	let albumId = $state<string | null>(null);
	let family = $state<EditionFamily | null>(null);

	// ── add to it ──
	let addQuery = $state('');
	let mine = $state<AlbumChoice[]>([]);
	let spotify = $state<AlbumSearchHit[] | null>(null);
	let searchingSpotify = $state(false);

	const search = async (q: string, put: (a: AlbumChoice[]) => void, current: () => boolean) => {
		try {
			const hits =
				q.length < 2
					? []
					: await getJson<AlbumChoice[]>(`/music/admin/library?albums=${encodeURIComponent(q)}`);
			if (!current()) return;
			put(hits);
			failed = '';
		} catch (e) {
			if (current()) failed = (e as Error).message;
		}
	};
	$effect(() => {
		const q = query.trim();
		let live = true;
		const t = setTimeout(
			() =>
				search(
					q,
					(a) => (found = a),
					() => live
				),
			250
		);
		return () => {
			live = false;
			clearTimeout(t);
		};
	});
	$effect(() => {
		const q = addQuery.trim();
		void queue.version;
		spotify = null;
		let live = true;
		const t = setTimeout(
			() =>
				search(
					q,
					(a) => (mine = a),
					() => live
				),
			250
		);
		return () => {
			live = false;
			clearTimeout(t);
		};
	});
	$effect(() => {
		const id = albumId;
		void queue.version;
		if (!id) return;
		let live = true;
		getJson<EditionFamily>(`/music/admin/library?family=${id}`)
			.then((f) => {
				if (live) family = f;
			})
			.catch((e: Error) => {
				if (live) failed = e.message;
			});
		return () => {
			live = false;
		};
	});

	function choose(a: AlbumChoice) {
		albumId = a.id;
		family = null;
		query = addQuery = '';
		found = [];
	}
	function close() {
		albumId = null;
		family = null;
		addQuery = '';
	}

	async function searchSpotify() {
		const q = addQuery.trim();
		searchingSpotify = true;
		failed = '';
		try {
			const { results } = await getJson<{ results: AlbumSearchHit[] }>(
				`/music/admin/search?q=${encodeURIComponent(q)}`
			);
			if (q === addQuery.trim()) spotify = results;
		} catch (e) {
			failed = (e as Error).message;
		} finally {
			searchingSpotify = false;
		}
	}

	const inFamily = $derived(
		new Set(family?.editions.flatMap((e) => [e.id, ...e.copies.map((c) => c.id)]))
	);
	const line = (a: { year: string | null; total_tracks: number | null }) =>
		`${a.year ?? '—'} · ${a.total_tracks == null ? '? tracks' : plural(a.total_tracks, 'track')}`;
</script>

{#snippet info(a: AlbumChoice, extra = '')}
	<Thumb src={a.cover_url} />
	<span class="min-w-0 flex-1 basis-[160px]">
		<span class="block text-[14px] leading-snug break-words">{a.name}</span>
		<span class="block text-[12px] text-ink-muted">{a.artist ?? '—'} · {line(a)}{extra}</span>
	</span>
{/snippet}

{#snippet addable(a: AlbumChoice, fromSpotify: boolean)}
	{@const mark = queue.marks[a.id]}
	<li class="flex flex-wrap items-center gap-3 border-b border-rule py-2.5 last:border-0">
		{@render info(a)}
		{#if mark}
			<span class={pendingNote}>{mark}</span>
		{:else}
			<div class="flex flex-wrap gap-2">
				<button
					type="button"
					class={solid}
					onclick={() =>
						queue.send(
							a.id,
							'Linking…',
							{ op: 'link', album: a.id, to: albumId! },
							fromSpotify ? a.id : undefined
						)}>Link as edition</button
				>
				{#if !fromSpotify}
					<button
						type="button"
						class={outline}
						onclick={() => queue.send(a.id, 'Joining…', { op: 'copy', album: a.id, to: albumId! })}
						>Same album</button
					>
				{/if}
			</div>
		{/if}
	</li>
{/snippet}

<ToolHeading title="Editions" note="Deluxe versions, director's cuts and re-releases" />
<div class={panel}>
	{#if !albumId}
		<label class="block">
			<span class={label}>Find an album in your library</span>
			<input type="search" bind:value={query} placeholder="album or artist" class={field} />
		</label>
		{#if found.length}
			<div class="mt-2.5 overflow-hidden rounded-sm border border-border-disabled">
				{#each found as a (a.id)}
					<button
						type="button"
						onclick={() => choose(a)}
						class="flex w-full items-center gap-3 border-b border-rule bg-field px-3 py-2.5 text-left transition-colors duration-150 last:border-0 hover:bg-rowhover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-copper"
					>
						{@render info(a)}
					</button>
				{/each}
			</div>
		{:else if query.trim().length >= 2 && !failed}
			<p class="mt-2.5 text-[13px] text-ink-muted">No album found yet.</p>
		{/if}
	{:else if !family}
		<p class="text-[13px] text-ink-muted">Loading editions…</p>
	{:else}
		<div class="flex items-center justify-between gap-3">
			<p class="text-[13px] text-ink-muted">
				{family.editions.length > 1
					? plural(family.editions.length, 'edition')
					: 'No other editions yet'}
			</p>
			<button type="button" class={outline} onclick={close}>Pick another album</button>
		</div>
		<ul class="mt-2">
			{#each family.editions as e (e.id)}
				{@const mark = queue.marks[e.id]}
				<li class="border-b border-rule py-3" aria-busy={!!mark}>
					<div class="flex flex-wrap items-center gap-3">
						{@render info(e, e.rating == null ? '' : ` · rated ${rate(e.rating)}`)}
						{#if mark}
							<span class={pendingNote}>{mark}</span>
						{:else if family.editions.length > 1}
							<div class="flex flex-wrap items-center gap-2">
								{#if e.is_base}
									<span class="u-caps px-1 font-mono text-[10px] tracking-[0.1em] text-ink-muted"
										>Base edition</span
									>
								{:else}
									<button
										type="button"
										class={outline}
										aria-label="Make {e.name} the base edition"
										onclick={() => queue.send(e.id, 'Setting base…', { op: 'base', album: e.id })}
										>Make base</button
									>
								{/if}
								<button
									type="button"
									class={outline}
									aria-label="Unlink {e.name}"
									onclick={() => queue.send(e.id, 'Unlinking…', { op: 'unlink', album: e.id })}
									>Unlink</button
								>
							</div>
						{/if}
					</div>
					{#each e.copies as c (c.id)}
						<div class="mt-2 flex flex-wrap items-center gap-3 sm:pl-[52px]">
							<p class="min-w-0 flex-1 basis-[160px] text-[12px] text-ink-muted">
								Includes another release: {c.name}, {line(c)}
							</p>
							{#if queue.marks[c.id]}
								<span class={pendingNote}>{queue.marks[c.id]}</span>
							{:else}
								<button
									type="button"
									class={outline}
									onclick={() => queue.send(c.id, 'Splitting…', { op: 'uncopy', album: c.id })}
									>Not the same album</button
								>
							{/if}
						</div>
					{/each}
				</li>
			{/each}
		</ul>

		<label class="mt-5 block">
			<span class={label}>Add an edition</span>
			<input type="search" bind:value={addQuery} placeholder="album or artist" class={field} />
		</label>
		{#if addQuery.trim().length >= 2}
			{@const others = mine.filter((a) => !inFamily.has(a.id))}
			<ul class="mt-2">
				{#each others as a (a.id)}
					{@render addable(a, false)}
				{:else}
					<li class="py-2 text-[13px] text-ink-muted">Nothing else in your library matches.</li>
				{/each}
			</ul>
			{#if spotify}
				{@const known = new Set([...inFamily, ...mine.map((a) => a.id)])}
				<p class="mt-4 text-[12px] text-ink-muted">
					From Spotify. Linking adds the album to your library without rating it.
				</p>
				<ul>
					{#each spotify.filter((a) => !known.has(a.id)) as a (a.id)}
						{@render addable({ ...a, year: a.release_date?.slice(0, 4) ?? null }, true)}
					{:else}
						<li class="py-2 text-[13px] text-ink-muted">Nothing new on Spotify matches.</li>
					{/each}
				</ul>
			{:else}
				<button
					type="button"
					class="{outline} mt-2"
					disabled={searchingSpotify}
					onclick={searchSpotify}
				>
					{searchingSpotify ? 'Searching Spotify…' : 'Search Spotify too'}
				</button>
			{/if}
		{/if}
	{/if}
	{#if failed}
		<p role="alert" class="mt-3 text-[13px] text-copper">{failed}</p>
	{/if}
</div>
