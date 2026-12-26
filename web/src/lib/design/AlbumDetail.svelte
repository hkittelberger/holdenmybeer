<script lang="ts">
	import { page } from '$app/state';
	import PackageCovers from './PackageCovers.svelte';
	import Sleeve from './Sleeve.svelte';
	import { focusTrap } from '$lib/actions/focusTrap';
	import { rate, fmt, dateLong, mmss, accents, noOrphan } from './tokens';
	import type { CatalogueAlbum } from '../../routes/music/+page.server';

	let {
		album,
		onclose,
		onartist,
		onedition,
		onpackage,
		switching = null,
		switchFailed = false
	}: {
		album: CatalogueAlbum;
		onclose: () => void;
		/** open the album artist's detail (the popup swaps to it) */
		onartist?: (artistId: string) => void;
		/** show another edition in this same panel */
		onedition?: (albumId: string) => void;
		/** show the other album of the package in this same panel */
		onpackage?: (albumId: string) => void;
		/** the edition or album being loaded, if any */
		switching?: string | null;
		switchFailed?: boolean;
	} = $props();

	const [c1, c2] = $derived(accents(album));
	const maxPct = $derived(Math.max(1, ...album.tracks.map((t) => t.pct)));
	const ratedEdition = $derived(
		album.rating == null ? album.editions.find((e) => e.rating != null) : undefined
	);
	/** the real position while some tracks are still missing from the list */
	const trackNo = (t: CatalogueAlbum['tracks'][number], i: number) =>
		(album.tracks.length < album.total_tracks && t.track_number) || i + 1;
	const hasExclusive = $derived(album.tracks.some((t) => t.exclusive));

	function keydown(e: KeyboardEvent) {
		if (e.key === 'Escape') onclose();
	}
</script>

<svelte:window onkeydown={keydown} />

<div class="fixed inset-0 z-50">
	<button
		aria-label="Close album detail"
		class="absolute inset-0 bg-scrim/45 backdrop-blur-[1px]"
		onclick={onclose}
	></button>

	<div
		use:focusTrap
		role="dialog"
		aria-modal="true"
		aria-label={`${album.name} detail`}
		tabindex="-1"
		data-surface="dark"
		class="noscroll absolute inset-y-0 right-0 w-full max-w-[640px] overflow-x-hidden overflow-y-auto text-popup-text shadow-[-24px_0_60px_rgb(from_var(--color-shade)_r_g_b_/_.4)] outline-none"
		style="
			background:
				radial-gradient(135% 42% at 50% 0%, color-mix(in oklab, {c2} 58%, transparent) 0%, transparent 68%),
				radial-gradient(100% 55% at 0% 100%, color-mix(in oklab, {c1} 26%, transparent) 0%, transparent 55%),
				linear-gradient(178deg,
					color-mix(in oklab, {c1} 74%, var(--color-popup-base)) 0%,
					color-mix(in oklab, {c1} 32%, var(--color-popup-base)) 42%,
					color-mix(in oklab, {c1} 16%, var(--color-popup-base)) 100%);
			animation: hm-slide-in 300ms cubic-bezier(.22,.7,.2,1);
		"
	>
		<div class="p-7">
			<div class="flex items-start justify-between">
				<p class="u-caps font-mono text-[11px] tracking-[0.18em] text-white/45">
					{album.rating == null ? 'Listening record' : 'Card detail'}
				</p>
				<button
					type="button"
					aria-label="Close album detail"
					onclick={onclose}
					class="grid size-10 place-items-center rounded-full border border-white/25 text-white/80 transition-colors duration-150 hover:border-copper-light hover:text-copper-light"
				>
					<span aria-hidden="true">✕</span>
				</button>
			</div>

			<div class="mt-6 flex gap-4 sm:gap-6">
				{#if album.behind}
					<PackageCovers
						{album}
						behind={album.behind}
						onswitch={onpackage}
						busy={switching === album.behind.id}
					/>
				{:else}
					<div
						class="h-[104px] w-[104px] shrink-0 overflow-hidden shadow-[0_12px_30px_rgb(from_var(--color-shade)_r_g_b_/_.35)] sm:h-[152px] sm:w-[152px]"
					>
						<Sleeve
							{album}
							cover={album.cover_url}
							alt="{album.name} by {album.artist} — album cover"
						/>
					</div>
				{/if}
				<div class="min-w-0 flex-1">
					{#if onartist && album.artist_id}
						<button
							type="button"
							onclick={() => album.artist_id && onartist(album.artist_id)}
							class="block max-w-full truncate text-left text-sm text-white/55 underline decoration-white/20 underline-offset-4 transition-colors duration-150 hover:text-copper-light hover:decoration-copper-light"
						>
							{album.artist}
						</button>
					{:else}
						<p class="truncate text-sm text-white/55">{album.artist}</p>
					{/if}
					<h2
						class="u-caps mt-1 font-display text-[clamp(20px,4.4vw,28px)] leading-[1.02] font-bold text-balance break-words"
						style="font-variation-settings:'wdth' 108"
					>
						{noOrphan(album.name)}
					</h2>
					<div class="mt-2 flex flex-wrap items-end gap-x-3 gap-y-1">
						{#if album.rating == null}
							<span
								class="u-caps font-mono text-[clamp(18px,4.5vw,24px)] leading-none font-medium text-white/75"
							>
								Not rated
							</span>
							<span
								class="u-caps pb-1 font-mono text-[10px] leading-tight tracking-[0.12em] text-white/45"
							>
								{#if ratedEdition}
									{ratedEdition.label} edition is rated {rate(ratedEdition.rating ?? 0)}
								{:else}
									In the listening record, not the index
								{/if}
							</span>
						{:else}
							<span class="font-mono text-[clamp(28px,8vw,40px)] leading-none font-medium">
								{rate(album.rating)}
							</span>
							<span
								class="u-caps pb-1 font-mono text-[10px] leading-tight tracking-[0.12em] text-white/50"
							>
								Out of 10 · Rated {dateLong(album.date_rated)}
							</span>
						{/if}
					</div>
					{#if album.behind}
						<p class="mt-2 text-[13px] leading-snug text-white/60">
							Reviewed together with {album.behind.name}
						</p>
					{/if}
					{#if page.data.isAdmin}
						<a
							href="/music/admin/edit?album={album.id}"
							class="u-caps mt-3 inline-flex min-h-9 items-center rounded-[2px] border border-copper-light/60 px-3 py-1 font-mono text-[11px] tracking-[0.1em] text-copper-light transition-colors duration-150 hover:bg-copper-light hover:text-ink"
						>
							{album.rating == null ? 'Rate this album' : 'Edit rating'}
						</a>
					{/if}
				</div>
			</div>

			{#if onedition && album.editions.length}
				<div class="mt-5">
					<div
						role="group"
						aria-label="Edition"
						aria-busy={switching !== null}
						class="flex flex-wrap gap-1.5"
					>
						{#each album.editions as e (e.id)}
							<button
								type="button"
								onclick={() => onedition(e.id)}
								aria-pressed={e.id === (switching ?? album.id)}
								class="min-h-9 max-w-full truncate rounded-[2px] border px-3 py-1 font-mono text-[11px] tracking-[0.04em] transition-colors duration-150 {e.id ===
								(switching ?? album.id)
									? 'border-copper-light bg-copper-light/12 text-copper-light'
									: 'border-white/20 text-white/60 hover:border-copper-light/60 hover:text-copper-light'}"
							>
								{e.label}
							</button>
						{/each}
					</div>
				</div>
			{/if}
			<p role="status" class="text-[12px] text-white/70 {switchFailed ? 'mt-2' : ''}">
				{switchFailed ? "Couldn't load that album. Try again." : ''}
			</p>

			{#if album.badges.length}
				<div class="mt-5 flex flex-wrap gap-2">
					{#each album.badges as b (b.text)}
						<span
							class="u-caps rounded-full border px-3 py-1 font-mono text-[10px] tracking-[0.1em] {b.kind ===
							'ranked'
								? 'border-copper-light/50 bg-copper-light/12 text-copper-light'
								: 'border-white/20 text-white/70'}"
						>
							<span aria-hidden="true">{{ ranked: '★', played: '◆', concert: '♪' }[b.kind]}</span>
							{b.text}
						</span>
					{/each}
				</div>
			{/if}

			{#snippet fact(k: string, v: string)}
				<div class="bg-popup/60 p-3">
					<p class="u-caps font-mono text-[9px] tracking-[0.14em] text-white/40">{k}</p>
					<p class="mt-1 font-mono">{v}</p>
				</div>
			{/snippet}
			<div class="mt-6 space-y-px overflow-hidden rounded-[3px] bg-white/10 text-sm">
				<div class="grid grid-cols-3 gap-px">
					{@render fact('Released', dateLong(album.release_date))}
					{@render fact('First listened', dateLong(album.first_listened))}
					{@render fact('Length', (album.length_estimated ? '≈ ' : '') + mmss(album.length_ms))}
				</div>
				<div
					class="grid gap-px {album.total_minutes > album.lifetime_minutes
						? 'grid-cols-3'
						: 'grid-cols-2'}"
				>
					{@render fact('Lifetime minutes', fmt(album.lifetime_minutes))}
					{#if album.total_minutes > album.lifetime_minutes}
						{@render fact('With shared songs', fmt(album.total_minutes))}
					{/if}
					{@render fact('Full plays ≈', fmt(album.plays))}
				</div>
			</div>

			{#if album.top_songs.length}
				<p class="u-caps mt-7 font-mono text-[10px] tracking-[0.14em] text-white/40">
					My top three from {album.behind ? 'the two records' : 'this record'}
				</p>
				<ol class="mt-2">
					{#each album.top_songs as t, i (t.uri)}
						<li class="flex items-center gap-3 border-b border-white/10 py-2.5 last:border-0">
							<span class="font-mono text-[11px] text-white/35"
								>{String(i + 1).padStart(2, '0')}</span
							>
							<span class="flex-1">{t.name}</span>
							<span class="font-mono text-[11px] text-white/45">{mmss(t.duration_ms)}</span>
						</li>
					{/each}
				</ol>
			{/if}

			{#if album.tracks.length <= 1}
				<p class="u-caps mt-7 font-mono text-[10px] tracking-[0.1em] text-white/30">
					Per-track breakdown fills in once the catalogue metadata finishes resolving.
				</p>
			{/if}

			{#if album.tracks.length > 1}
				<div class="mt-7 flex items-baseline justify-between">
					<p class="u-caps font-mono text-[10px] tracking-[0.14em] text-white/40">
						Share of my plays on this record
					</p>
					<p class="u-caps font-mono text-[9px] tracking-[0.12em] text-white/30">Track order ↓</p>
				</div>
				<ul class="mt-2 space-y-1.5">
					{#each album.tracks as t, i (t.uri)}
						<li class="flex items-center gap-3">
							<span class="w-5 font-mono text-[11px] text-white/30"
								>{String(trackNo(t, i)).padStart(2, '0')}</span
							>
							<span class="flex w-[34%] shrink-0 items-center gap-1.5 text-[13px]">
								<span class="truncate">{t.name}</span>
								{#if t.exclusive}
									<span aria-hidden="true" class="size-1 shrink-0 rounded-full bg-copper-light"
									></span>
									<span class="sr-only">(only on this edition)</span>
								{/if}
							</span>
							<span class="relative h-2 flex-1 overflow-hidden rounded-full bg-white/10">
								<span
									class="absolute inset-y-0 left-0 rounded-full"
									style="width:{Math.max(
										2,
										(t.pct / maxPct) * 100
									)}%;background:linear-gradient(90deg,{c2},var(--color-copper-light))"
								></span>
							</span>
							<span
								class="w-11 text-right font-mono text-[11px] {t.pct === maxPct
									? 'text-copper-light'
									: 'text-white/45'}"
							>
								{t.pct.toFixed(1)}%
							</span>
						</li>
					{/each}
				</ul>
				{#if hasExclusive}
					<p aria-hidden="true" class="mt-3 flex items-center gap-2 text-[12px] text-white/50">
						<span class="size-1 rounded-full bg-copper-light"></span>
						Only on this edition
					</p>
				{/if}
				{#if album.tracks.length < album.total_tracks}
					<p class="mt-3 text-[12px] text-white/50">
						{album.tracks.length} of {album.total_tracks} tracks so far. The rest fill in as the catalogue
						metadata resolves.
					</p>
				{/if}
			{/if}

			{#if album.review_notes}
				<div
					class="mt-7 overflow-hidden rounded-[3px] bg-card text-[15px] text-ink"
					style="border-left:4px double var(--color-copper); padding:14px 22px 20px"
				>
					<p class="u-caps mb-2 font-mono text-[10px] tracking-[0.14em] text-ink-faint">
						Liner note
					</p>
					<p
						class="leading-[28px]"
						style="background-image:repeating-linear-gradient(to bottom, transparent 0 27px, var(--color-card-line) 27px 28px); background-position:0 6px"
					>
						{album.review_notes}
					</p>
				</div>
			{/if}
		</div>
	</div>
</div>
