<script lang="ts">
	import type { AlbumSearchHit } from '$lib/spotify-types';
	import { getJson } from './decisions.svelte';
	import { field, label as labelClass } from './styles';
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

	let query = $state('');
	let results = $state<AlbumSearchHit[]>([]);
	let busy = $state(false);
	let failed = $state('');
	let debounce: ReturnType<typeof setTimeout>;

	function run() {
		clearTimeout(debounce);
		oninput?.();
		const q = query.trim();
		if (q.length < 2) {
			results = [];
			return;
		}
		debounce = setTimeout(async () => {
			busy = true;
			failed = '';
			try {
				const found = await getJson<{ results: AlbumSearchHit[] }>(
					`/music/admin/search?q=${encodeURIComponent(q)}`
				);
				if (q === query.trim()) results = found.results;
			} catch (e) {
				failed = (e as Error).message || 'Search failed.';
				results = [];
			} finally {
				busy = false;
			}
		}, 300);
	}

	async function pick(hit: AlbumSearchHit) {
		busy = true;
		failed = '';
		try {
			await onpick(hit);
			results = [];
			query = '';
		} catch (e) {
			failed = (e as Error).message || 'Lookup failed.';
		} finally {
			busy = false;
		}
	}
</script>

<label class="block">
	<span class={labelClass}>{label}</span>
	<input
		type="search"
		bind:value={query}
		oninput={run}
		placeholder="album or artist"
		class={field}
	/>
</label>

{#if busy}
	<p class="u-caps mt-2 font-mono text-[10px] tracking-[0.1em] text-ink-faint">
		Fetching catalogue…
	</p>
{/if}
{#if failed}
	<div
		role="alert"
		class="mt-2 flex items-start gap-2 rounded-sm border border-copper bg-copper-wash px-3 py-2"
	>
		<span class="font-mono text-[12px] text-copper">!</span>
		<p class="text-[13px] text-ink-muted">{failed}</p>
	</div>
{/if}

{#if results.length}
	<div class="mt-2.5 overflow-hidden rounded-sm border border-border-disabled">
		{#each results as r (r.id)}
			<button
				type="button"
				disabled={busy}
				onclick={() => pick(r)}
				class="flex w-full items-center gap-3 border-b border-rule bg-field px-3 py-2.5 text-left transition-colors duration-150 last:border-0 hover:bg-rowhover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-copper"
			>
				<Thumb src={r.cover_url} />
				<span class="min-w-0 flex-1">
					<span class="block truncate text-[14px]">{r.name}</span>
					<span class="block truncate text-[11px] text-ink-faint">
						{r.artist} · {r.release_date?.slice(0, 4) ?? '—'} · {r.total_tracks ?? '?'} tracks
					</span>
				</span>
				<span class="u-caps font-mono text-[10px] tracking-[0.08em] text-copper">Select</span>
			</button>
		{/each}
	</div>
{/if}
