<script lang="ts">
	import type { AlbumSearchHit } from '$lib/spotify-types';
	import { getJson } from './decisions.svelte';
	import LookupSearch from './LookupSearch.svelte';
	import Thumb from './Thumb.svelte';

	let {
		label,
		onpick,
		oninput
	}: {
		label: string;
		/** resolves once the album is loaded; rejects to show why it wasn't */
		onpick: (hit: AlbumSearchHit) => Promise<void>;
		oninput?: () => void;
	} = $props();

	const find = async (q: string) =>
		(await getJson<{ results: AlbumSearchHit[] }>(`/music/admin/search?q=${encodeURIComponent(q)}`))
			.results;
</script>

<LookupSearch
	{label}
	placeholder="album or artist"
	working="Fetching catalogue…"
	id={(r) => r.id}
	live
	{find}
	{onpick}
	{oninput}
>
	{#snippet row(r)}
		<Thumb src={r.cover_url} />
		<span class="min-w-0 flex-1">
			<span class="block truncate text-[14px]">{r.name}</span>
			<span class="block truncate text-[11px] text-ink-faint">
				{r.artist} · {r.release_date?.slice(0, 4) ?? '—'} · {r.total_tracks ?? '?'} tracks
			</span>
		</span>
	{/snippet}
</LookupSearch>
