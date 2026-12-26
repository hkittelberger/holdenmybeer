<script lang="ts">
	import { mmss } from '$lib/design/tokens';
	import type { SongWithVersions } from '$lib/song-tools';
	import { getJson, plural, type DecisionQueue } from './decisions.svelte';
	import { field, label, outline, pendingNote, solid } from './styles';
	import Thumb from './Thumb.svelte';

	let { queue }: { queue: DecisionQueue } = $props();

	let query = $state('');
	const STEP = 5;
	let shown = $state(STEP);
	let songs = $state<SongWithVersions[] | null>(null); // null = nothing searched yet
	let input: HTMLInputElement;
	let failed = $state('');
	/** the song being merged into another one by hand */
	let moving = $state<SongWithVersions | null>(null);

	// reload on typing and after every save; only the newest answer counts
	let latest = 0;
	$effect(() => {
		const q = query.trim();
		void queue.version;
		const mine = ++latest;
		if (q.length < 2) {
			songs = null;
			failed = '';
			return;
		}
		const t = setTimeout(async () => {
			try {
				const found = await getJson<SongWithVersions[]>(
					`/music/admin/library?songs=${encodeURIComponent(q)}`
				);
				if (mine === latest) [songs, failed] = [found, ''];
			} catch (e) {
				if (mine === latest) failed = (e as Error).message;
			}
		}, 250);
		return () => clearTimeout(t);
	});
	$effect(() => {
		void query;
		shown = STEP;
	});

	function startMoving(s: SongWithVersions) {
		moving = s;
		query = '';
		input.focus();
	}
</script>

<label class="block">
	<span class={label}>Merged songs</span>
	<input
		bind:this={input}
		type="search"
		bind:value={query}
		placeholder="song, artist or album"
		class={field}
	/>
</label>

<div
	class="sm:order-1 sm:col-span-2 {moving || failed || query.trim().length >= 2 ? '' : 'hidden'}"
>
	{#if moving}
		<div
			class="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-sm border border-copper bg-copper-wash px-3 py-2"
		>
			<p class="text-[13px]">
				Merging “{moving.name}” by {moving.artist ?? 'unknown'}. Search for the song it belongs to
				and choose Merge here.
			</p>
			<button type="button" class={outline} onclick={() => (moving = null)}>Cancel</button>
		</div>
	{/if}

	{#if failed}
		<p role="alert" class="text-[13px] text-copper">{failed}</p>
	{:else if songs === null}
		{#if query.trim().length >= 2}
			<p class="text-[13px] text-ink-muted">Searching songs…</p>
		{/if}
	{:else}
		<p class="text-[12px] text-ink-muted">
			{songs.length === 20 ? 'First 20 songs, merged ones on top' : plural(songs.length, 'song')}
		</p>
		<ul>
			{#each songs.slice(0, shown) as s (s.key)}
				{@const mark = queue.marks[`song:${s.key}`]}
				<li class="border-b border-rule py-3 last:border-0" aria-busy={!!mark}>
					<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
						<p class="min-w-0 text-[14px] break-words">
							{s.name}
							<span class="text-[12px] text-ink-muted">
								{s.artist ?? 'Unknown artist'} · {plural(
									s.versions.reduce((n, v) => n + v.plays, 0),
									'play'
								)}
							</span>
						</p>
						{#if mark}
							<span class={pendingNote}>{mark}</span>
						{:else if !moving}
							<button type="button" class={outline} onclick={() => startMoving(s)}>
								Merge into…
							</button>
						{:else if moving.key !== s.key}
							<button
								type="button"
								class={solid}
								onclick={() => {
									queue.send(`song:${s.key}`, 'Merging…', {
										op: 'merge',
										song: moving!.key,
										into: s.key
									});
									query = moving!.name;
									moving = null;
								}}>Merge here</button
							>
						{/if}
					</div>
					{#if s.versions.length > 1}
						<ul class="mt-2 space-y-2">
							{#each s.versions as v (v.uri)}
								{@const leaving = queue.marks[v.uri]}
								<li class="flex items-center gap-3">
									<Thumb src={v.cover_url} size="size-8" />
									<div class="min-w-0 flex-1 text-[12px] leading-snug text-ink-muted">
										<p class="break-words text-ink">{v.album ?? 'No album'}</p>
										<p class="break-words">
											{v.name !== s.name ? `${v.name} · ` : ''}{v.year ?? '—'} · {v.duration_ms
												? mmss(v.duration_ms)
												: '?:??'} · {plural(v.plays, 'play')}
										</p>
									</div>
									{#if s.versions.length === 2}
										<!-- one button for both, below: either way it ends as two songs -->
									{:else if leaving}
										<span class={pendingNote}>{leaving}</span>
									{:else}
										<button
											type="button"
											class={outline}
											aria-label="Remove the version on {v.album ?? 'no album'} from {s.name}"
											onclick={() =>
												queue.send(v.uri, 'Removing…', { op: 'separate', track: v.uri })}
											>Remove from this song</button
										>
									{/if}
								</li>
							{/each}
						</ul>
						{#if s.versions.length === 2}
							{@const other = s.versions[1]}
							<div class="mt-2 flex min-h-9 items-center">
								{#if queue.marks[other.uri]}
									<span class={pendingNote}>{queue.marks[other.uri]}</span>
								{:else}
									<button
										type="button"
										class={outline}
										aria-label="Split the two versions of {s.name}"
										onclick={() =>
											queue.send(other.uri, 'Splitting…', { op: 'separate', track: other.uri })}
										>Split these two</button
									>
								{/if}
							</div>
						{/if}
					{/if}
				</li>
			{/each}
		</ul>
		{#if songs.length > shown}
			<button type="button" class={outline} onclick={() => (shown = songs!.length)}>
				Show {songs.length - shown} more
			</button>
		{/if}
	{/if}
</div>
