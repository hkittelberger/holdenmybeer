<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import AlbumDetail from './AlbumDetail.svelte';
	import type { CatalogueAlbum } from '../../routes/music/+page.server';

	let {
		id,
		initial,
		onclose,
		onartist,
		onswitch
	}: {
		id: string;
		/** already-loaded detail for `id`, shown without a request */
		initial?: CatalogueAlbum;
		onclose: () => void;
		onartist?: (artistId: string) => void;
		/** another edition is now showing in this panel */
		onswitch?: (albumId: string) => void;
	} = $props();

	let album = $state.raw<CatalogueAlbum | null>(untrack(() => initial ?? null));
	let switching = $state<string | null>(null);
	let switchFailed = $state(false);

	// the id on screen or on its way; doesn't need to be reactive
	let current: string | null = untrack(() => (initial ? id : null));
	const loaded = new Map<string, CatalogueAlbum>();

	async function load(albumId: string): Promise<CatalogueAlbum> {
		const hit = loaded.get(albumId);
		if (hit) return hit;
		const r = await fetch(`/music/album/${albumId}`);
		if (!r.ok) throw new Error(`album ${albumId}: ${r.status}`);
		const d: CatalogueAlbum = await r.json();
		loaded.set(albumId, d);
		return d;
	}

	$effect(() => {
		const albumId = id;
		if (albumId === current) return;
		current = albumId;
		album = null;
		load(albumId)
			.then((d) => {
				if (current === albumId) album = d;
			})
			.catch(() => {
				if (current === albumId) onclose();
			});
	});

	/** Swap the panel's contents once the other edition is ready, so nothing
	 *  closes or flashes. The latest click wins. */
	async function switchTo(albumId: string) {
		switchFailed = false;
		if (albumId === album?.id) {
			switching = null;
			return;
		}
		if (album) loaded.set(album.id, album);
		switching = albumId;
		try {
			const next = await load(albumId);
			await coverReady(next.cover_url);
			if (switching !== albumId || closed) return;
			current = albumId;
			album = next;
			switching = null;
			onswitch?.(albumId);
		} catch {
			if (switching !== albumId) return;
			switching = null;
			switchFailed = true;
		}
	}

	/** Cover and colours should change together, but don't wait long for it. */
	function coverReady(url: string | null): Promise<unknown> {
		if (!url) return Promise.resolve();
		const img = new Image();
		img.src = url;
		return Promise.race([img.decode().catch(() => {}), new Promise((r) => setTimeout(r, 500))]);
	}

	let closed = false;
	onDestroy(() => (closed = true));

	function keydown(e: KeyboardEvent) {
		if (e.key === 'Escape') onclose();
	}
</script>

<svelte:window onkeydown={keydown} />

{#if album}
	<AlbumDetail {album} {onclose} {onartist} onedition={switchTo} {switching} {switchFailed} />
{:else}
	<div class="fixed inset-0 z-50">
		<button aria-label="Close album detail" class="absolute inset-0 bg-ink/45" onclick={onclose}
		></button>
		<div
			role="dialog"
			aria-modal="true"
			aria-busy="true"
			aria-label="Loading album detail"
			class="absolute inset-y-0 right-0 w-full max-w-[640px] bg-[#12160f] p-7"
		>
			<div class="h-8 w-40 animate-pulse rounded bg-white/10"></div>
			<div class="mt-6 h-32 animate-pulse rounded bg-white/5"></div>
			<div class="mt-4 h-24 animate-pulse rounded bg-white/5"></div>
		</div>
	</div>
{/if}
