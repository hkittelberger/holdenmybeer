<script lang="ts">
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import Sleeve from '$lib/design/Sleeve.svelte';
	import { dateLong, fmt, hmmss, rate } from '$lib/design/tokens';
	import type { ReviewRecord } from '$lib/review-types';
	import type { EditionFamily } from '$lib/song-tools';
	import type { AlbumFull, AlbumSearchHit } from '$lib/spotify-types';
	import type { CatalogueAlbum } from '../../routes/music/+page.server';
	import AlbumSearch from './AlbumSearch.svelte';
	import MoreMenu from './MoreMenu.svelte';
	import SaveButton from './SaveButton.svelte';
	import Spinner from './Spinner.svelte';
	import { getJson, plural } from './decisions.svelte';
	import { field, label, outline, solid } from './styles';

	// ── the review in the form ──
	let reviewId = $state<number | null>(null); // null = not filed yet
	let front = $state.raw<AlbumFull | null>(null);
	let back = $state.raw<AlbumFull | null>(null);
	let editions = $state<string[]>([]); // other editions that get this score
	let replace = $state<number[]>([]); // reviews agreed to be replaced
	let rating = $state(8);
	let dateRated = $state('');
	let top = $state(['', '', '']);
	let notes = $state('');
	let concerts = $state<number[]>([]); // years seen live

	// album records fresh from Spotify, stored along with the review
	let fetched = $state.raw<Record<string, AlbumFull>>({});
	// what the review held when it was opened: names for anything not listed now
	let opened = $state.raw<ReviewRecord | null>(null);

	// ── what the form is waiting for ──
	let adding = $state(false); // the package search is open
	let addingConcert = $state(false); // the year box is open
	let concertYear = $state<number | null>(null);
	let removing = $state(false); // asked before clearing top songs
	let conflict = $state.raw<{ review: ReviewRecord; accept: () => void } | null>(null);
	let error = $state('');
	let done = $state('');
	let saving = $state<'save' | 'delete' | null>(null);
	let opening = $state(false); // an album is on its way in from a link
	let box: HTMLElement;

	const names = (r: ReviewRecord) =>
		r.albums
			.filter((a) => a.role !== 'edition')
			.map((a) => a.name)
			.join(' + ');
	const albums = $derived([front, back].filter((a): a is AlbumFull => !!a));
	const title = $derived(albums.map((a) => a.name).join(' + '));

	function reset() {
		reviewId = front = back = opened = conflict = null;
		editions = [];
		replace = [];
		fetched = {};
		families = {};
		adding = removing = opening = addingConcert = false;
		concerts = [];
		concertYear = null;
		error = '';
	}

	/** Open a stored review, whichever of its albums it was reached from. */
	export function edit(r: ReviewRecord, fresh: AlbumFull | null = null) {
		reset();
		done = '';
		opened = r;
		reviewId = r.id;
		const pick = (role: 'lead' | 'package') => {
			const a = r.albums.find((x) => x.role === role) ?? null;
			return a && fresh?.id === a.id ? fresh : a;
		};
		front = pick('lead');
		back = pick('package');
		if (fresh && (fresh.id === front?.id || fresh.id === back?.id)) fetched = { [fresh.id]: fresh };
		editions = r.albums.filter((a) => a.role === 'edition').map((a) => a.id);
		rating = r.rating;
		dateRated = r.date_rated ?? '';
		notes = r.review_notes ?? '';
		concerts = [...r.concert_years];
		top = [0, 1, 2].map((i) => r.top_songs[i]?.uri ?? '');
	}

	// ── looking albums up ──
	interface Lookup {
		album: AlbumFull;
		existing: ReviewRecord | null;
		/** store this record with the review */
		fresh: boolean;
	}
	const fetchAlbum = (id: string) =>
		getJson<{
			album: AlbumFull | null;
			existing: ReviewRecord | null;
			fromSpotify: boolean;
		}>(`/music/admin/lookup/${encodeURIComponent(id)}`);
	async function lookUp(hit: AlbumSearchHit): Promise<Lookup> {
		const r = await fetchAlbum(hit.id);
		// a search hit carries everything except the tracklist, which is enough
		// to file a rating while Spotify won't give the rest
		const partial: AlbumFull = {
			...hit,
			uri: `spotify:album:${hit.id}`,
			artist_uri: hit.artist_id ? `spotify:artist:${hit.artist_id}` : '',
			total_duration_ms: 0,
			tracks: []
		};
		return { album: r.album ?? partial, existing: r.existing, fresh: r.fromSpotify || !r.album };
	}

	async function start(hit: AlbumSearchHit) {
		show(await lookUp(hit));
	}

	/** Open an album by id: its review if it has one, else a blank card. */
	export async function open(id: string) {
		reset();
		done = '';
		opening = true;
		try {
			const { album, existing, fromSpotify } = await fetchAlbum(id);
			if (!opening) return; // something else was picked meanwhile
			if (!album) throw new Error('That album could not be found.');
			show({ album, existing, fresh: fromSpotify });
		} catch (e) {
			if (opening) error = `Couldn't open that album. ${(e as Error).message}`;
		} finally {
			opening = false;
		}
	}

	function show({ album, existing, fresh }: Lookup) {
		if (existing) return edit(existing, fresh ? album : null);
		reset();
		front = album;
		if (fresh) fetched = { [album.id]: album };
		rating = 8;
		dateRated = new Date().toISOString().slice(0, 10);
		notes = '';
		top = ['', '', ''];
	}

	async function addBack(hit: AlbumSearchHit) {
		const { album, existing, fresh } = await lookUp(hit);
		if (album.id === front?.id) throw new Error('That is the album you started with.');
		if (families[front!.id]?.editions.some((e) => sameAlbum(e, album.id)))
			throw new Error(
				`“${album.name}” is another edition of ${front!.name}. Use “Also apply this score to” instead.`
			);
		if (existing && existing.id === reviewId && existing.id !== null) {
			const stored = existing.albums.find((a) => a.role === 'package');
			if (!stored) throw new Error('That album is already part of this review.');
			// taken out of this package a moment ago: put it back
			back = fresh && album.id === stored.id ? album : stored;
			adding = false;
			return;
		}
		const accept = () => {
			back = album;
			if (fresh) fetched = { ...fetched, [album.id]: album };
			adding = false;
		};
		if (existing) ask(existing, accept);
		else accept();
	}

	// ── replacing another review ──
	function ask(review: ReviewRecord, accept: () => void) {
		if (replace.includes(review.id)) return accept();
		conflict = {
			review,
			accept: () => {
				replace.push(review.id);
				conflict = null;
				error = '';
				accept();
			}
		};
	}

	// ── the package ──
	function swap() {
		[front, back] = [back, front];
	}
	const onlyOnBack = $derived.by(() => {
		const mine = new Set(front?.tracks.map((t) => t.uri));
		return new Set(back?.tracks.map((t) => t.uri).filter((uri) => !mine.has(uri)));
	});
	const picksLost = $derived(top.filter((uri) => onlyOnBack.has(uri)));
	function removeBack() {
		if (picksLost.length && !removing) {
			removing = true;
			return;
		}
		const theirs = families[back!.id]?.editions ?? [];
		editions = editions.filter((id) => !theirs.some((e) => sameAlbum(e, id)));
		const lost = new Set(picksLost);
		const kept = top.filter((uri) => uri && !lost.has(uri));
		top = [0, 1, 2].map((i) => kept[i] ?? '');
		back = null;
		removing = false;
	}

	// ── concerts ──
	const thisYear = new Date().getFullYear();
	/** what is saved: the badges, and a year typed but not added yet */
	const concertYears = $derived(
		addingConcert &&
			Number.isInteger(concertYear) &&
			concertYear! >= 1900 &&
			concertYear! <= thisYear &&
			!concerts.includes(concertYear!)
			? [...concerts, concertYear!]
			: concerts
	);
	function addConcert(e: SubmitEvent) {
		e.preventDefault();
		concerts = [...concertYears].sort((a, b) => a - b);
		concertYear = null;
		addingConcert = false;
	}
	const focusNow = (el: HTMLElement) => el.focus();

	const menuItems = $derived([
		{ text: 'Add concert badge', run: () => (addingConcert = true) },
		...(back
			? [
					{ text: 'Swap front and back', run: swap },
					{ text: `Remove ${back.name} from package`, run: removeBack }
				]
			: [{ text: 'Package with another album', run: () => (adding = true) }])
	]);

	// ── my listening, as the album popup shows it ──
	type Listening = Pick<CatalogueAlbum, 'lifetime_minutes' | 'first_listened'>;
	/** null = still loading; 'none' = not in the library */
	let listening = $state.raw<Record<string, Listening | 'none' | null>>({});
	$effect(() => {
		for (const { id } of albums)
			if (!(id in listening)) {
				listening = { ...listening, [id]: null };
				fetch(`/music/album/${id}`, { cache: 'no-cache' })
					.then((r) => (r.ok ? r.json() : 'none'))
					.catch(() => 'none' as const)
					.then((d) => (listening = { ...listening, [id]: d }));
			}
	});

	/** Spotify's length, else the sum of a complete tracklist */
	const lengthOf = (a: AlbumFull) =>
		a.total_duration_ms ||
		(a.tracks.length >= (a.total_tracks ?? Infinity)
			? a.tracks.reduce((n, t) => n + t.duration_ms, 0)
			: 0);
	const facts = (a: AlbumFull): [string, string][] => {
		const heard = listening[a.id];
		const from = (f: (l: Listening) => string) =>
			heard ? (heard === 'none' ? '—' : f(heard)) : '…';
		return [
			['Album', a.name],
			['Artist', a.artist],
			['Released', dateLong(a.release_date)],
			['Tracks', String(a.total_tracks ?? (a.tracks.length || '—'))],
			['Length', lengthOf(a) ? hmmss(lengthOf(a)) : '—'],
			['Lifetime minutes', from((l) => fmt(l.lifetime_minutes))],
			['First listened', from((l) => dateLong(l.first_listened))]
		];
	};

	// ── other editions ──
	let families = $state.raw<Record<string, EditionFamily | null>>({});
	const sameAlbum = (e: EditionFamily['editions'][number], id: string) =>
		e.id === id || e.copies.some((c) => c.id === id);
	$effect(() => {
		for (const { id } of albums)
			if (!(id in families)) {
				families = { ...families, [id]: null };
				getJson<EditionFamily>(`/music/admin/library?family=${id}`)
					.then((f) => (families = { ...families, [id]: f }))
					.catch(() => {}); // not in the library yet: no editions to offer
			}
	});
	const offered = $derived(
		albums.flatMap(
			(a) => families[a.id]?.editions.filter((e) => !albums.some((x) => sameAlbum(e, x.id))) ?? []
		)
	);
	/** scored with this review, but no longer an edition of its albums */
	const loose = $derived(
		(opened?.albums ?? []).filter(
			(a) =>
				a.role === 'edition' &&
				albums.every((x) => families[x.id]) &&
				!offered.some((e) => sameAlbum(e, a.id))
		)
	);
	const isOn = (e: EditionFamily['editions'][number]) => editions.some((id) => sameAlbum(e, id));
	let checking = $state('');
	async function toggle(e: EditionFamily['editions'][number]) {
		if (isOn(e)) {
			editions = editions.filter((id) => !sameAlbum(e, id));
			return;
		}
		const accept = () => editions.push(e.id);
		checking = e.id;
		error = '';
		try {
			const { review } = await getJson<{ review: ReviewRecord | null }>(
				`/music/admin/library?review=${e.id}`
			);
			if (review && review.id !== reviewId) ask(review, accept);
			else accept();
		} catch (err) {
			error = (err as Error).message;
		} finally {
			checking = '';
		}
	}

	// ── top songs ──
	const groups = $derived.by(() => {
		const out = albums
			.filter((a) => a.tracks.length)
			.map((a) => ({ name: a.name, tracks: a.tracks.map((t) => ({ uri: t.uri, name: t.name })) }));
		// A saved pick that isn't on the lists (they may be missing, or it is
		// from another edition) must stay selectable, or saving would erase it.
		const listed = new Set(out.flatMap((g) => g.tracks.map((t) => t.uri)));
		const saved = top.filter((uri) => uri && !listed.has(uri));
		if (saved.length)
			out.push({
				name: 'Saved earlier',
				tracks: [...new Set(saved)].map((uri) => ({
					uri,
					name: opened?.top_songs.find((s) => s.uri === uri)?.name ?? 'Saved pick, name unknown'
				}))
			});
		return out;
	});
	const songName = (uri: string) =>
		groups.flatMap((g) => g.tracks).find((t) => t.uri === uri)?.name ?? uri;

	// ── saving ──
	const submit = (verb: 'save' | 'delete') => () => {
		const text = verb === 'delete' ? 'Removed' : reviewId !== null ? 'Saved' : 'Filed';
		const what = title;
		saving = verb;
		error = '';
		return async ({
			result,
			update
		}: {
			result: { type: string; data?: Record<string, unknown>; error?: { message?: string } };
			update: (o?: { reset?: boolean }) => Promise<void>;
		}) => {
			try {
				await update({ reset: false });
			} finally {
				saving = null;
			}
			if (result.type === 'success') {
				reset();
				done = `${text} “${what}”`;
				// the form just folded up: keep the confirmation in view
				await tick();
				box.scrollIntoView({ block: 'nearest' });
				return;
			}
			error = String(result.data?.error ?? result.error?.message ?? 'Not saved. Try again.');
			// a review filed since the form was opened: ask, then save again
			const [other] = (result.data?.conflicts ?? []) as ReviewRecord[];
			if (other) ask(other, () => (error = 'Press save again to replace it.'));
		};
	};
	const deleteQuestion = $derived(
		back || editions.length
			? `Delete this review? ${title} will be unrated${editions.length ? ', and so will the other editions with this score' : ''}.`
			: 'Remove this rating from the index?'
	);
</script>

{#snippet cover(a: AlbumFull, size: string)}
	<span
		class="{size} shrink-0 overflow-hidden rounded-[2px] shadow-[0_3px_10px_rgb(from_var(--color-shade)_r_g_b_/_.16)]"
	>
		<Sleeve
			album={{ id: a.id, accent_1: null, accent_2: null }}
			cover={a.cover_url}
			alt="{a.name} by {a.artist} — album cover"
		/>
	</span>
{/snippet}

{#snippet card(a: AlbumFull, place: string)}
	<div class="flex flex-1 basis-[300px] flex-wrap gap-4">
		{@render cover(a, 'h-16 w-16')}
		<div class="min-w-0 flex-1">
			{#if place}
				<p class="u-caps mb-1.5 font-mono text-[10px] tracking-[0.1em] text-copper">{place}</p>
			{/if}
			<dl class="flex flex-wrap gap-x-7 gap-y-2.5">
				{#each facts(a) as [k, v] (k)}
					<div class="min-w-0">
						<dt class="u-caps font-mono text-[9px] tracking-[0.14em] text-ink-faint">{k}</dt>
						<dd class="mt-0.5 text-[14px] break-words">{v}</dd>
					</div>
				{/each}
			</dl>
		</div>
	</div>
{/snippet}

<p role="status" class="sr-only">
	{saving ? 'Saving. This can take a few seconds.' : opening ? 'Opening the album.' : ''}
</p>
<!-- nothing in here can be changed or sent twice while a save is on its way -->
<div
	bind:this={box}
	id="album-form"
	inert={!!saving}
	class="mt-4 scroll-mt-20 rounded-[3px] border border-border bg-raised p-5"
>
	{#if done && !front}
		<p
			role="status"
			class="u-caps mb-3 rounded-sm border border-copper/40 bg-copper-wash px-3 py-2 font-mono text-[11px] tracking-[0.06em] text-copper"
		>
			{done} ✓ — search for the next one
		</p>
	{/if}
	<AlbumSearch label="Search Spotify catalogue" onpick={start} oninput={() => (done = '')} />

	{#if opening}
		<p class="mt-4 flex items-center gap-2.5 text-[13px] text-ink-muted">
			<Spinner /> Opening the album…
		</p>
	{:else if error && !front}
		<p role="alert" class="mt-4 text-[13px] text-copper">{error}</p>
	{/if}

	{#if front}
		<!-- ── the albums ── -->
		<div class="relative mt-4 rounded-sm border border-border-disabled bg-sunken p-3.5">
			{#if !adding && !removing}
				<div class="absolute top-1.5 right-1.5 z-10">
					<MoreMenu label="Album options" items={menuItems} />
				</div>
			{/if}
			<div class="flex flex-wrap gap-x-6 gap-y-4 pr-9">
				{@render card(front, back ? 'In front' : '')}
				{#if back}{@render card(back, 'Behind')}{/if}
			</div>
			{#if reviewId !== null}
				<p class="u-caps mt-3 font-mono text-[10px] tracking-[0.06em] text-copper">
					Editing existing rating
				</p>
			{/if}

			{#if concerts.length}
				<ul class="mt-3 flex flex-wrap gap-2">
					{#each concerts as year (year)}
						<li
							class="u-caps flex items-center rounded-full border border-border-strong pl-3 font-mono text-[10px] tracking-[0.1em]"
						>
							<span aria-hidden="true" class="mr-1.5">♪</span>Saw in concert {year}
							<button
								type="button"
								aria-label="Remove concert {year}"
								onclick={() => (concerts = concerts.filter((y) => y !== year))}
								class="grid size-8 place-items-center rounded-full text-ink-muted hover:text-copper"
								><span aria-hidden="true">✕</span></button
							>
						</li>
					{/each}
				</ul>
			{/if}

			{#if back && removing}
				<div role="alert" class="mt-3 rounded-sm border border-copper bg-copper-wash px-3 py-3">
					<p class="text-[13px]">
						Removing {back.name} also clears
						{picksLost.length === 1 ? 'this top song' : 'these top songs'}:
						{picksLost.map((uri) => `“${songName(uri)}”`).join(', ')}.
					</p>
					<div class="mt-2.5 flex flex-wrap gap-2">
						<button type="button" class={solid} onclick={removeBack}>Remove and clear</button>
						<button type="button" class={outline} onclick={() => (removing = false)}>Keep it</button
						>
					</div>
				</div>
			{/if}
		</div>

		{#if addingConcert}
			<form
				onsubmit={addConcert}
				class="mt-3 flex flex-wrap items-end gap-2 rounded-sm border border-border-disabled p-3.5"
			>
				<label class="block w-36">
					<span class={label}>Year of the concert</span>
					<input
						use:focusNow
						type="number"
						bind:value={concertYear}
						required
						min="1900"
						max={thisYear}
						placeholder={String(thisYear)}
						class={field}
					/>
				</label>
				<button class="{solid} min-h-10">Add badge</button>
				<button
					type="button"
					class="{outline} min-h-10"
					onclick={() => {
						addingConcert = false;
						concertYear = null;
					}}>Cancel</button
				>
				<p class="w-full text-[12px] text-ink-muted">Kept when you save the rating below.</p>
			</form>
		{/if}

		{#if adding && !back}
			<div class="mt-3 rounded-sm border border-border-disabled p-3.5">
				<div class="flex items-start justify-between gap-3">
					<p class="text-[13px] text-ink-muted">
						Both albums share one score and review. The one you add goes behind {front.name}.
					</p>
					<button
						type="button"
						class={outline}
						onclick={() => {
							adding = false;
							conflict = null;
						}}>Cancel</button
					>
				</div>
				<div class="mt-3">
					<AlbumSearch label="Album to add" onpick={addBack} oninput={() => (conflict = null)} />
				</div>
			</div>
		{/if}

		<!-- ── other editions ── -->
		{#if offered.length || loose.length}
			<fieldset class="mt-4">
				<legend class={label}>Also apply this score to</legend>
				<div class="flex flex-col gap-1">
					{#each offered as e (e.id)}
						<label class="flex min-h-9 cursor-pointer items-center gap-2.5 text-[14px]">
							<input
								type="checkbox"
								checked={isOn(e)}
								disabled={!!checking}
								onclick={(ev) => {
									ev.preventDefault();
									toggle(e);
								}}
								class="size-4 shrink-0"
							/>
							<span>
								{e.name}
								<span class="text-[12px] text-ink-muted"
									>{e.year ?? '—'} · {e.total_tracks == null
										? '? tracks'
										: plural(e.total_tracks, 'track')}</span
								>
							</span>
						</label>
					{/each}
					{#each loose as a (a.id)}
						<label class="flex min-h-9 cursor-pointer items-center gap-2.5 text-[14px]">
							<input type="checkbox" bind:group={editions} value={a.id} class="size-4 shrink-0" />
							{a.name}
						</label>
					{/each}
				</div>
			</fieldset>
		{/if}

		<!-- ── another review is in the way ── -->
		{#if conflict}
			{@const r = conflict.review}
			{@const songs = r.top_songs.map((s) => s.name).filter(Boolean)}
			<div role="alert" class="mt-4 rounded-sm border border-copper bg-copper-wash p-4">
				<p class="text-[14px] font-semibold">{names(r)} already has a review</p>
				<div class="mt-3 flex gap-3.5 rounded-sm bg-raised p-3.5">
					{@render cover(r.albums[0], 'h-14 w-14')}
					<div class="min-w-0 flex-1 text-[13px]">
						<p>
							<span class="font-mono text-[18px]">{rate(r.rating)}</span>
							<span class="text-ink-muted">
								· rated {dateLong(r.date_rated)}{r.showcase_rank
									? ` · No. ${r.showcase_rank} in your Top 5`
									: ''}
							</span>
						</p>
						{#if songs.length}
							<p class="mt-1.5 text-ink-muted">Top songs: {songs.join(', ')}</p>
						{/if}
						{#if r.review_notes}
							<p class="mt-1.5 max-h-48 overflow-y-auto whitespace-pre-line">{r.review_notes}</p>
						{/if}
					</div>
				</div>
				<p class="mt-3 text-[13px]">
					{r.albums.length > 1
						? 'If you replace it, this album moves to the review you are editing. The old review stays with its other albums.'
						: `If you replace it, this review is deleted when you save${r.showcase_rank ? ', and its Top 5 slot is emptied' : ''}.`}
				</p>
				<div class="mt-3 flex flex-wrap gap-2">
					<button type="button" class={solid} onclick={conflict.accept}>Replace that review</button>
					<button type="button" class={outline} onclick={() => (conflict = null)}>Keep it</button>
				</div>
			</div>
		{/if}

		{#each albums.filter((a) => !a.tracks.length) as a (a.id)}
			<div
				class="mt-3 flex items-start gap-2 rounded-sm border border-copper bg-copper-wash px-3 py-2"
			>
				<span class="font-mono text-[12px] text-copper">!</span>
				<p class="text-[13px] text-ink-muted">
					Spotify isn't giving out the tracklist of {a.name} right now, so its songs aren't in the menus
					below. You can still save, and any top songs you already picked are kept.
				</p>
			</div>
		{/each}

		<!-- ── the review ── -->
		<form
			method="POST"
			action="?/saveRating"
			use:enhance={submit('save')}
			class="mt-4 space-y-4"
			aria-busy={!!saving}
		>
			<input type="hidden" name="review_id" value={reviewId ?? ''} />
			<input type="hidden" name="lead" value={front.id} />
			<input type="hidden" name="back" value={back?.id ?? ''} />
			<input type="hidden" name="editions" value={JSON.stringify(editions)} />
			<input type="hidden" name="concert_years" value={JSON.stringify(concertYears)} />
			<input type="hidden" name="replace" value={JSON.stringify(replace)} />
			<input
				type="hidden"
				name="albums_json"
				value={JSON.stringify(albums.map((a) => fetched[a.id]).filter(Boolean))}
			/>

			<div
				class="flex flex-wrap gap-x-6 gap-y-4 transition-opacity duration-150"
				class:opacity-50={!!saving}
			>
				<label class="block flex-[0_0_220px]">
					<span
						class="u-caps mb-1.5 flex justify-between font-mono text-[9px] tracking-[0.14em] text-ink-faint"
					>
						<span>Rating / 10</span><span class="text-[13px] text-ink">{rate(rating)}</span>
					</span>
					<input
						type="range"
						name="rating"
						min="0"
						max="10"
						step="0.5"
						bind:value={rating}
						class="h-6 w-full accent-copper"
					/>
				</label>
				<label class="block flex-[0_0_170px]">
					<span class={label}>Date rated</span>
					<input
						type="date"
						name="date_rated"
						bind:value={dateRated}
						class="field w-full rounded-sm border border-border-strong bg-field px-2.5 py-2 font-mono text-[13px]"
					/>
				</label>
			</div>

			<div class="flex flex-wrap gap-3 transition-opacity duration-150" class:opacity-50={!!saving}>
				{#each [0, 1, 2] as i (i)}
					<label class="block min-w-0 flex-1 basis-[200px]">
						<span class={label}>Top song {i + 1}</span>
						<select
							name="top{i + 1}"
							bind:value={top[i]}
							class="field w-full rounded-sm border border-border-strong bg-field px-2.5 py-2 text-[13px]"
						>
							<option value="">— none —</option>
							{#if groups.length > 1}
								{#each groups as g, n (n)}
									<optgroup label={g.name}>
										{#each g.tracks as t (t.uri)}
											<option value={t.uri}>{t.name}</option>
										{/each}
									</optgroup>
								{/each}
							{:else}
								{#each groups[0]?.tracks ?? [] as t (t.uri)}
									<option value={t.uri}>{t.name}</option>
								{/each}
							{/if}
						</select>
					</label>
				{/each}
			</div>

			<label class="block transition-opacity duration-150" class:opacity-50={!!saving}>
				<span
					class="u-caps mb-1.5 flex justify-between font-mono text-[9px] tracking-[0.14em] text-ink-faint"
				>
					<span>Review / notes</span><span>{notes.length} / 1000</span>
				</span>
				<textarea
					name="review_notes"
					bind:value={notes}
					rows="6"
					maxlength="1000"
					placeholder="What it sounded like, when, and why the score."
					class="field w-full resize-y rounded-sm border border-border-strong bg-field px-3 py-2.5 text-sm leading-relaxed"
				></textarea>
			</label>

			<div class="flex flex-wrap items-center gap-3">
				<SaveButton
					large
					label={reviewId !== null ? 'Save changes' : 'File this card'}
					busy={saving === 'save'}
					disabled={!!saving || !!conflict || removing}
				/>
				{#if saving === 'save'}
					<span class="text-[13px] text-ink-muted">
						{reviewId === null
							? 'Filing the album and grouping its songs. This can take a few seconds.'
							: 'Hold on, this can take a few seconds.'}
					</span>
				{:else}
					<button
						type="button"
						onclick={reset}
						class="u-caps font-mono text-[10px] tracking-[0.1em] text-ink-faint hover:text-copper"
					>
						Clear
					</button>
				{/if}
			</div>
			{#if error}
				<p role="alert" class="text-[13px] text-copper">{error}</p>
			{/if}
		</form>

		{#if reviewId !== null}
			<form
				method="POST"
				action="?/deleteRating"
				use:enhance={submit('delete')}
				class="mt-3 border-t border-rule pt-3"
			>
				<input type="hidden" name="review_id" value={reviewId} />
				<button
					class="u-caps inline-flex items-center gap-2 font-mono text-[10px] tracking-[0.1em] text-ink-faint hover:text-copper"
					onclick={(e) => {
						if (!confirm(deleteQuestion)) e.preventDefault();
					}}
				>
					{#if saving === 'delete'}<Spinner /> Deleting…{:else}Delete this rating{/if}
				</button>
			</form>
		{/if}
	{/if}
</div>
