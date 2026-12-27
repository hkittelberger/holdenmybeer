<script lang="ts">
	import { goto } from '$app/navigation';
	import { page, navigating } from '$app/state';
	import SectionHeader from '$lib/design/SectionHeader.svelte';
	import StatTile from '$lib/design/StatTile.svelte';
	import YearChips from '$lib/design/YearChips.svelte';
	import BarChart from '$lib/design/BarChart.svelte';
	import RankBoard from '$lib/design/RankBoard.svelte';
	import MetricToggle from '$lib/design/MetricToggle.svelte';
	import Heatmap from '$lib/design/Heatmap.svelte';
	import DiscoveryChart from '$lib/design/DiscoveryChart.svelte';
	import ArtistDetail from '$lib/design/ArtistDetail.svelte';
	import AlbumDetailById from '$lib/design/AlbumDetailById.svelte';
	import Seo from '$lib/components/Seo.svelte';
	import Breadcrumbs from '$lib/components/Breadcrumbs.svelte';
	import { fmt, mmss } from '$lib/design/tokens';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	type Period = number | 'all';

	const yearHref = (y: Period) => {
		const u = new URL(page.url);
		u.searchParams.set('year', String(y));
		return u.pathname + u.search;
	};
	function setYear(y: number) {
		goto(yearHref(y), { keepFocus: true, noScroll: true });
	}
	// what the stats below are scoped to, for headings/labels
	const periodLabel = $derived(data.allTime ? 'all time' : String(data.year));
	// the period a navigation is currently loading (for the optimistic highlight)
	const pendingYear = $derived<Period | null>(
		navigating.to?.url.pathname === page.url.pathname
			? navigating.to.url.searchParams.get('year') === 'all'
				? 'all'
				: Number(navigating.to.url.searchParams.get('year')) || null
			: null
	);
	// Hold the switching treatment for a floor of ~280ms total even when the
	// data was already preloaded (hover) — so the transition reads the same on
	// desktop and mobile instead of flashing invisibly.
	let switchingYear = $state(false);
	let litYear = $state<Period | null>(null);
	let switchStartedAt = 0;
	$effect(() => {
		if (pendingYear !== null) {
			if (!switchingYear) {
				switchingYear = true;
				switchStartedAt = Date.now();
			}
			litYear = pendingYear;
		} else if (switchingYear) {
			const remaining = Math.max(0, 280 - (Date.now() - switchStartedAt));
			const t = setTimeout(() => {
				switchingYear = false;
				litYear = null;
			}, remaining);
			return () => clearTimeout(t);
		}
	});

	let songMetric = $state<'plays' | 'minutes'>('plays');
	let discoveryMode = $state<'artists' | 'tracks'>('tracks');
	let openArtist = $state<string | null>(null);
	let openAlbum = $state<string | null>(null);

	const artistItems = $derived(
		data.artists.map((a) => ({
			key: a.id,
			primary: a.name,
			image_url: a.image_url,
			value: a.minutes
		}))
	);
	const albumItems = $derived(
		data.albums.map((a) => ({
			key: a.id,
			primary: a.name,
			secondary: a.artist,
			cover_url: a.cover_url,
			accent_1: a.accent_1,
			accent_2: a.accent_2,
			value: a.minutes
		}))
	);
	const songRank = (s: (typeof data.songs)[number]) =>
		songMetric === 'plays' ? s.plays_rank : s.minutes_rank;
	const songItems = $derived(
		data.songs
			.filter((s) => songRank(s) <= 100)
			.sort((a, b) => songRank(a) - songRank(b))
			.map((s) => ({
				key: s.uri,
				primary: s.name,
				secondary: [s.artist, s.duration_ms ? mmss(s.duration_ms) : null]
					.filter(Boolean)
					.join(' · '),
				cover_url: s.cover_url,
				accent_1: s.accent_1,
				accent_2: s.accent_2,
				value: songMetric === 'plays' ? s.plays : s.minutes
			}))
	);

	const disc = $derived(
		data.discovery.reduce(
			(acc, m) => {
				acc.nw += discoveryMode === 'artists' ? m.artist_new : m.track_new;
				acc.rp += discoveryMode === 'artists' ? m.artist_repeat : m.track_repeat;
				return acc;
			},
			{ nw: 0, rp: 0 }
		)
	);

	const busiestLabel = $derived(
		data.calendarMeta.busiestDay
			? new Date(data.calendarMeta.busiestDay + 'T00:00:00').toLocaleDateString('en-US', {
					month: 'short',
					year: 'numeric'
				})
			: '—'
	);

	const panel = 'mat rounded-[3px] border border-border bg-raised p-5';
</script>

<Seo
	title="Listening Stats"
	description="Seven years of Spotify listening, year by year: total minutes, top artists, albums and songs, a daily listening heatmap, and a new-vs-repeat discovery chart."
	path="/music/stats"
/>
<Breadcrumbs
	items={[
		{ label: 'Home', href: '/' },
		{ label: 'Music', href: '/music' },
		{ label: 'Stats', href: '/music/stats' }
	]}
/>

<div class="mx-auto max-w-[1180px] px-[22px] py-12">
	<SectionHeader kicker="Section C — Listening Record" title="The year in minutes">
		{#snippet action()}
			{#if data.spotifyProfileUrl}
				<a
					href={data.spotifyProfileUrl}
					target="_blank"
					rel="noopener noreferrer"
					class="u-caps inline-block rounded-sm border border-copper px-3 py-2 font-mono text-[11px] tracking-[0.1em] text-copper transition-colors duration-150 hover:bg-copper hover:text-copper-text"
				>
					Spotify profile ↗
				</a>
			{/if}
		{/snippet}
	</SectionHeader>

	<div class="-mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
		<YearChips
			years={data.years}
			selected={data.allTime ? 'all' : data.year}
			pending={litYear}
			href={yearHref}
			showAllTime
		/>
		<span
			class="u-caps font-mono text-[10px] tracking-[0.14em] text-ink-faintest transition-opacity"
			class:opacity-0={!switchingYear}
			role="status"
			aria-live="polite"
		>
			{#if switchingYear}Loading {litYear === 'all' ? 'all time' : litYear}…{/if}
		</span>
	</div>

	<!-- everything below the year selector reloads on year change -->
	<div
		class="transition-opacity duration-150"
		class:opacity-40={switchingYear}
		aria-busy={switchingYear}
	>
		<!-- stat tiles -->
		<div class="mt-8 grid gap-6 sm:grid-cols-3">
			<StatTile
				label={data.allTime ? 'Minutes, all time' : `Minutes in ${data.year}`}
				value={fmt(data.totals.minutes)}
				note="{fmt(data.totals.hours)} hours of listening"
			/>
			<StatTile
				label={data.allTime ? 'Albums rated' : `Albums rated ${data.year}`}
				value={fmt(data.totals.albumsRated)}
				note={data.allTime ? 'cards in the index' : 'cards filed this year'}
			/>
			<StatTile label="Mean score" value={data.totals.meanScore} note="across the whole index" />
		</div>

		<!-- minutes per year -->
		<div class="{panel} mt-6">
			<div class="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<h3 class="u-caps font-display text-[15px] font-bold tracking-[0.06em] text-ink">
					Minutes listened per year
				</h3>
				<span class="u-caps font-mono text-[10px] tracking-[0.1em] text-ink-faintest">
					Click a bar to switch year
				</span>
			</div>
			<BarChart
				data={data.perYear.map((y) => ({ year: y.year, value: y.minutes }))}
				selected={data.allTime ? null : data.year}
				onselect={setYear}
			/>
		</div>

		<!-- artist / album boards -->
		<div class="mt-6 grid gap-6 lg:grid-cols-2">
			<RankBoard
				title="By artist — {periodLabel}"
				items={artistItems}
				visual="monogram"
				noun="artists"
				showBar
				valueSuffix="min"
				onselect={(it) => (openArtist = it.key)}
				emptyNote="Artist minutes fill in as the catalogue metadata resolves."
			/>
			<RankBoard
				title="By album — {periodLabel}"
				items={albumItems}
				noun="albums"
				visual="cover"
				valueSuffix="min"
				onselect={(it) => (openAlbum = it.key)}
				emptyNote="Album minutes fill in as the catalogue metadata resolves."
			/>
		</div>

		<!-- top songs -->
		<div class="mt-6">
			<RankBoard
				title={data.allTime ? 'Top songs, all time' : `Top songs of ${data.year}`}
				items={songItems}
				noun="songs"
				visual="cover"
				valueSuffix={songMetric}
			>
				{#snippet headerExtra()}
					<MetricToggle options={['plays', 'minutes']} bind:value={songMetric} label="Metric" />
				{/snippet}
			</RankBoard>
			{#if !data.allTime && data.yearPlaylistUrl}
				<!-- Spotify won't expose playlist contents to this app, so the
				     year's playlist is just a link out. -->
				<p class="mt-5 text-right">
					<a
						href={data.yearPlaylistUrl}
						target="_blank"
						rel="noopener noreferrer"
						class="u-caps font-mono text-[11px] tracking-[0.12em] text-copper underline decoration-copper/40 underline-offset-4 transition-colors duration-150 hover:text-copper-deep hover:decoration-copper"
					>
						{data.yearPlaylistName ?? `My ${data.year} playlist`} on Spotify ↗
					</a>
				</p>
			{/if}
		</div>

		{#if !data.allTime}
			<!-- listening calendar -->
			<div class="{panel} mt-6">
				<div class="mb-1 flex flex-wrap items-baseline justify-between gap-2">
					<h3 class="u-caps font-display text-[15px] font-bold tracking-[0.06em] text-ink">
						Listening calendar — {data.year}
					</h3>
					<div
						class="u-caps flex items-center gap-1.5 font-mono text-[9px] tracking-[0.1em] text-ink-faintest"
					>
						Quiet
						{#each [1, 2, 3, 4, 5].map((n) => `var(--color-heat-${n})`) as c (c)}
							<span class="h-3 w-3 rounded-[1px]" style="background:{c}"></span>
						{/each}
						Heavy
					</div>
				</div>
				<p class="u-caps mb-3 font-mono text-[10px] tracking-[0.08em] text-ink-faint">
					{fmt(data.calendarMeta.daysWithListening)} days with listening · busiest {busiestLabel} ·
					{fmt(data.calendarMeta.busiestMinutes)} min · shades are your own quantiles
				</p>
				<Heatmap year={data.year} days={data.calendar} quantiles={data.calendarMeta.quantiles} />
			</div>

			<!-- discovery -->
			<div class="{panel} mt-6">
				<div class="mb-1 flex flex-wrap items-baseline justify-between gap-2">
					<h3 class="u-caps font-display text-[15px] font-bold tracking-[0.06em] text-ink">
						Discovery rate — {data.year}
					</h3>
					<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
						<span
							class="u-caps flex items-center gap-1.5 font-mono text-[9px] tracking-[0.1em] text-ink-faint"
						>
							<span class="h-3 w-3 rounded-[1px] bg-copper"></span>New
							<span class="ml-2 h-3 w-3 rounded-[1px] bg-bar-inactive"></span>Repeat
						</span>
						<MetricToggle options={['artists', 'tracks']} bind:value={discoveryMode} />
					</div>
				</div>
				<p class="u-caps mb-3 font-mono text-[10px] tracking-[0.08em] text-ink-faint">
					{fmt(disc.nw)} new · {fmt(disc.rp)} repeat {discoveryMode} this year
				</p>
				<DiscoveryChart months={data.discovery} mode={discoveryMode} />
			</div>
		{/if}
	</div>
</div>

{#if openArtist}
	<ArtistDetail
		id={openArtist}
		years={data.years}
		year={data.allTime ? 'all' : data.year}
		onclose={() => (openArtist = null)}
		onalbum={(id) => {
			openArtist = null;
			openAlbum = id;
		}}
	/>
{/if}
{#if openAlbum}
	<AlbumDetailById
		id={openAlbum}
		onclose={() => (openAlbum = null)}
		onswitch={(id) => (openAlbum = id)}
		onartist={(id) => {
			openAlbum = null;
			openArtist = id;
		}}
	/>
{/if}
