import type { Pool } from '@neondatabase/serverless';
import type {
	AlbumBadge,
	AlbumEdition,
	CatalogueAlbum,
	CatalogueTrack,
	TopSong
} from '../../routes/music/+page.server';

const COUNTED = `(p.source = 'live' or p.ms_played >= 30000)`;
const MS = `(case when p.source = 'live' then p.duration_ms else p.ms_played end)`;

// Until the songs are regrouped, a new album stands for itself and a new
// track is its own song.
const FAMILY = `coalesce(family_key, canonical_id, id)`;
const SONG = `coalesce(t.song_key, t.uri)`;

interface AlbumRow {
	id: string;
	grp: string; // the copy that stands for this album; same for all its copies
	fam: string; // the base edition
	name: string;
	artist: string | null;
	artist_id: string | null;
	cover_url: string | null;
	accent_1: string | null;
	accent_2: string | null;
	release_date: string | null;
	review_id: number | null;
	role: 'lead' | 'package' | 'edition' | null; // its part in the review; null = not rated
	rating: string | null; // null = not rated
	date_rated: string | null;
	review_notes: string | null;
	concert_years: number[] | null;
	showcase_rank: number | null;
	top_songs: string[] | null;
	total_tracks: number | null;
	total_duration_ms: number | null;
}
interface TrackRow {
	album_id: string;
	uri: string;
	song: string;
	name: string;
	duration_ms: number | null;
	disc_number: number | null;
	track_number: number | null;
}
interface PlayRow {
	song: string;
	album_id: string | null; // the release it was played from
	plays: string;
	ms: string;
	first_play: string;
}
interface EditionRow {
	id: string;
	name: string;
	is_base: boolean;
	total_tracks: number | null;
	rating: string | null;
	songs: string[];
	complete: boolean;
}

/**
 * Albums in the shape both the ranking page and the album popup render: every
 * rated album, or just the one asked for (rated or not, any copy of it).
 *
 * A track's plays are all plays of that song, from any release. Two totals:
 *  - lifetime_minutes: songs whose home is this album; same as Top Albums
 *  - total_minutes:    every song on the album, each once
 * A package ranks with both its albums together, each song once.
 *
 * Three small steps of indexed lookups, grouped here rather than in one big
 * statement: Postgres misjudges that one badly enough to spend most of a
 * second compiling it.
 */
export async function loadAlbums(pool: Pool, id: string | null = null): Promise<CatalogueAlbum[]> {
	// Rated albums and the one asked for, with all their editions and copies.
	const { rows: albums } = await pool.query<AlbumRow>(
		`select al.id, coalesce(al.canonical_id, al.id) as grp,
			coalesce(al.family_key, al.canonical_id, al.id) as fam,
			al.name, ar.name as artist, ar.id as artist_id, al.cover_url, al.accent_1, al.accent_2,
			al.total_tracks, al.total_duration_ms,
			to_char(al.release_date, 'YYYY-MM-DD') as release_date,
			ra.review_id, ra.role, r.rating::text, to_char(r.date_rated, 'YYYY-MM-DD') as date_rated,
			r.review_notes, r.showcase_rank, r.top_songs, r.concert_years
		 from albums al
		 left join artists ar on ar.id = al.primary_artist_id
		 left join review_albums ra on ra.album_id = al.id
		 left join reviews r on r.id = ra.review_id
		 where coalesce(al.family_key, al.canonical_id, al.id) in (
			select ${FAMILY} from albums
			where id = $1 or id in (select album_id from review_albums)
		 )
		 order by al.release_date, al.name, al.id`,
		[id]
	);
	const copiesOf = Map.groupBy(albums, (a) => a.grp);
	/** the copy to show: the preferred one if rated, else a rated one, else the main one */
	const shownCopy = (grp: string, prefer: string | null): AlbumRow => {
		const copies = copiesOf.get(grp)!;
		const rated = copies.filter((c) => c.rating != null);
		return (
			rated.find((c) => c.id === prefer) ??
			rated[0] ??
			copies.find((c) => c.id === grp) ??
			copies[0]
		);
	};

	// one per review: the lead album stands for it
	const rated = albums.filter((a) => a.role === 'lead');
	const backOf = new Map(
		albums.filter((a) => a.role === 'package').map((a) => [a.review_id, a] as const)
	);
	const leadOf = new Map(rated.map((a) => [a.review_id, a]));
	/** the other album of its package; an edition goes with the side it is an edition of */
	const behind = (a: AlbumRow): AlbumRow | null => {
		const back = backOf.get(a.review_id);
		if (a.review_id === null || !back) return null;
		const lead = leadOf.get(a.review_id)!;
		const onBack = a.role === 'package' || (a.role === 'edition' && a.fam === back.fam);
		return onBack ? lead : back;
	};
	const asked = albums.find((a) => a.id === id);
	if (id !== null && !asked) return [];
	const wanted = asked ? [shownCopy(asked.grp, asked.id)] : rated;

	const { rows: trackRows } = await pool.query<TrackRow>(
		`select t.album_id, t.uri, ${SONG} as song, t.name, t.duration_ms, t.disc_number, t.track_number
		 from tracks t where t.album_id = any($1)`,
		[albums.map((a) => a.id)]
	);
	const grpOf = new Map(albums.map((a) => [a.id, a.grp]));
	const tracksOf = Map.groupBy(trackRows, (t) => grpOf.get(t.album_id)!);
	const songsOf = (grp: string) => [...new Set((tracksOf.get(grp) ?? []).map((t) => t.song))];

	const counted = [...new Set(wanted.flatMap((a) => [a, behind(a) ?? a]))];
	const songs = [...new Set(counted.flatMap((a) => songsOf(a.grp)))];
	const picks = [...new Set(wanted.flatMap((a) => a.top_songs ?? []))];
	const [playsR, homesR, picksR, playedR] = await Promise.all([
		pool.query<PlayRow>(
			`select ${SONG} as song, t.album_id, count(*)::text as plays,
				coalesce(sum(${MS}), 0)::text as ms,
				to_char(min(p.played_at) at time zone 'America/New_York', 'YYYY-MM-DD') as first_play
			 from tracks t
			 join plays p on p.track_uri = t.uri
			 where (t.song_key = any($1) or (t.song_key is null and t.uri = any($1))) and ${COUNTED}
			 group by 1, 2`,
			[songs]
		),
		pool.query<{ song: string; grp: string }>(
			`select s.song_key as song, coalesce(al.canonical_id, al.id) as grp
			 from songs s join albums al on al.id = s.home_album_id
			 where s.song_key = any($1)`,
			[songs]
		),
		pool.query<TopSong>(
			`select uri, name, coalesce(duration_ms, 0) as duration_ms
			 from tracks where uri = any($1) and name <> ''`,
			[picks]
		),
		// each year's five most played albums, as Top Albums ranks them
		pool.query<{ album_id: string; year: number; n: number }>(
			`select album_id, year, n from (
				select y.album_id, y.year,
					row_number() over (partition by y.year order by y.minutes desc, y.album_id)::int as n
				from yearly_album_minutes y
				join albums al on al.id = y.album_id
				join artists ar on ar.id = al.primary_artist_id
				where y.minutes > 0
			 ) ranked
			 where n <= 5 order by year desc`
		)
	]);
	const pickOf = new Map(picksR.rows.map((t) => [t.uri, t]));
	const playsOf = Map.groupBy(playsR.rows, (p) => p.song);
	const homeOf = new Map(homesR.rows.map((h) => [h.song, h.grp]));
	const songPlays = (song: string) =>
		(playsOf.get(song) ?? []).reduce((n, p) => n + Number(p.plays), 0);

	const totals = new Map(
		counted.map((a) => {
			let total = 0;
			let home = 0;
			let firstHere: string | null = null;
			let firstAnywhere: string | null = null;
			const earlier = (x: string | null, y: string) => (x === null || y < x ? y : x);
			for (const p of songsOf(a.grp).flatMap((s) => playsOf.get(s) ?? [])) {
				const from = p.album_id && grpOf.get(p.album_id);
				total += Number(p.ms);
				if ((homeOf.get(p.song) ?? from) === a.grp) home += Number(p.ms);
				if (from === a.grp) firstHere = earlier(firstHere, p.first_play);
				firstAnywhere = earlier(firstAnywhere, p.first_play);
			}
			return [a.id, { total, home, first: firstHere ?? firstAnywhere }];
		})
	);

	/** minutes that rank a review: all its songs, each once */
	const packageMs = (a: AlbumRow): number => {
		const b = behind(a);
		if (!b) return totals.get(a.id)!.total;
		return [...new Set([...songsOf(a.grp), ...songsOf(b.grp)])]
			.flatMap((s) => playsOf.get(s) ?? [])
			.reduce((n, p) => n + Number(p.ms), 0);
	};

	/** Every edition of an album, base first; just itself when there is only one. */
	const editionsOf = (a: AlbumRow): EditionRow[] =>
		[...new Set(albums.filter((x) => x.fam === a.fam).map((x) => x.grp))]
			.map((grp) => {
				const e = grp === a.grp ? a : shownCopy(grp, null);
				return {
					id: e.id,
					name: e.name,
					is_base: grp === a.fam,
					total_tracks: e.total_tracks,
					rating: e.rating,
					songs: songsOf(grp),
					complete:
						e.total_tracks !== null &&
						(tracksOf.get(grp) ?? []).filter((t) => t.album_id === e.id).length >= e.total_tracks
				};
			})
			.sort((x, y) => Number(y.is_base) - Number(x.is_base));

	return wanted.map((a) => {
		const editions = editionsOf(a);
		const known = tracksOf.get(a.grp) ?? [];
		const tracks = tracklist(a, known, songPlays, exclusiveSongs(a.id, editions));
		const { total, home, first } = totals.get(a.id)!;

		const { ms: lengthMs, estimated } = runtime(a, tracks);
		const other = behind(a);
		const otherMs = other
			? runtime(other, tracklist(other, tracksOf.get(other.grp) ?? [], songPlays, new Set())).ms
			: 0;

		const totalMinutes = Math.round(total / 60000);
		// the Top 5 place and concerts are the review's; a year's minutes are the album's own
		const badges: AlbumBadge[] = [];
		if (a.showcase_rank && a.showcase_rank <= 5)
			badges.push({ kind: 'ranked', text: `#${a.showcase_rank} Ranked All Time` });
		if (a.concert_years?.length)
			badges.push({ kind: 'concert', text: `Saw in concert ${a.concert_years.join(', ')}` });
		for (const p of playedR.rows)
			if (grpOf.get(p.album_id) === a.grp)
				badges.push({ kind: 'played', text: `#${p.n} Most Played of ${p.year}` });

		return {
			id: a.id,
			name: a.name,
			artist: a.artist ?? '—',
			artist_id: a.artist_id,
			cover_url: a.cover_url,
			accent_1: a.accent_1,
			accent_2: a.accent_2,
			release_date: a.release_date,
			rating: a.rating == null ? null : Number(a.rating),
			date_rated: a.date_rated,
			review_notes: a.review_notes,
			showcase_rank: a.showcase_rank,
			lifetime_minutes: Math.round(home / 60000),
			total_minutes: totalMinutes,
			package_minutes: Math.round(packageMs(a) / 60000),
			package_length_ms: lengthMs + otherMs,
			plays:
				lengthMs > 0 && totalMinutes > 0
					? Math.max(1, Math.round(totalMinutes / (lengthMs / 60000)))
					: 0,
			first_listened: first,
			length_ms: lengthMs,
			length_estimated: estimated,
			total_tracks: a.total_tracks ?? tracks.length,
			top_songs: (a.top_songs ?? []).flatMap((uri) => pickOf.get(uri) ?? []),
			tracks,
			badges,
			editions: editionList(a.id, editions),
			behind: other && {
				id: other.id,
				name: other.name,
				artist: other.artist ?? '—',
				cover_url: other.cover_url,
				accent_1: other.accent_1,
				accent_2: other.accent_2
			}
		};
	});
}

/** Exact from the album metadata when we have it, else the sum of the known
 *  tracks, scaled up if some are still missing. */
function runtime(album: AlbumRow, tracks: CatalogueTrack[]): { ms: number; estimated: boolean } {
	if (album.total_duration_ms) return { ms: album.total_duration_ms, estimated: false };
	if (!tracks.length) return { ms: 0, estimated: false };
	const known = tracks.reduce((s, t) => s + t.duration_ms, 0);
	const total = album.total_tracks ?? tracks.length;
	return tracks.length < total
		? { ms: Math.round((known / tracks.length) * total), estimated: true }
		: { ms: known, estimated: false };
}

/** Album order, one row per song. Tracks known only from another copy of the
 *  album fill the gaps while this copy's own tracklist is incomplete. */
function tracklist(
	album: AlbumRow,
	known: TrackRow[],
	songPlays: (song: string) => number,
	exclusive: Set<string>
): CatalogueTrack[] {
	const slot = (t: TrackRow) => `${t.disc_number ?? 1}/${t.track_number ?? t.uri}`;
	const totalTracks = album.total_tracks ?? 0;
	const own = known.filter((t) => t.album_id === album.id);
	const taken = new Set(own.map(slot));
	const rows = [...own];
	if (own.length < totalTracks)
		for (const t of known) {
			if (t.album_id === album.id || taken.has(slot(t)) || rows.length >= totalTracks) continue;
			taken.add(slot(t));
			rows.push(t);
		}
	rows.sort(
		(x, y) =>
			(x.disc_number ?? 1) - (y.disc_number ?? 1) ||
			(x.track_number ?? 999) - (y.track_number ?? 999) ||
			(x.uri < y.uri ? -1 : 1)
	);
	const seen = new Set<string>();
	const once = rows.filter((t) => !seen.has(t.song) && seen.add(t.song));
	const totalPlays = once.reduce((s, t) => s + songPlays(t.song), 0) || 1;
	return once.map((t) => ({
		uri: t.uri,
		name: t.name,
		duration_ms: t.duration_ms ?? 0,
		disc_number: t.disc_number,
		track_number: t.track_number,
		plays: songPlays(t.song),
		pct: (songPlays(t.song) / totalPlays) * 100,
		exclusive: exclusive.has(t.song)
	}));
}

/** Songs no other edition has. Empty for the base edition, and while another
 *  edition's tracklist is incomplete, since the song might be on it. */
function exclusiveSongs(id: string, editions: EditionRow[]): Set<string> {
	const me = editions.find((e) => e.id === id);
	const others = editions.filter((e) => e.id !== id);
	if (!me || me.is_base || !others.every((e) => e.complete)) return new Set();
	const elsewhere = new Set(others.flatMap((e) => e.songs));
	return new Set(me.songs.filter((s) => !elsewhere.has(s)));
}

/** What the switcher offers: the base, plus every edition that differs from it
 *  or is rated. Empty when there is nothing to switch to. */
function editionList(id: string, editions: EditionRow[]): AlbumEdition[] {
	const base = editions.find((e) => e.is_base);
	const baseSongs = new Set(base?.songs);
	const shown = editions.filter(
		(e) =>
			e.is_base ||
			e.id === id ||
			e.rating != null ||
			e.songs.length !== baseSongs.size ||
			e.songs.some((s) => !baseSongs.has(s))
	);
	if (shown.length < 2) return [];
	const labels = editionLabels(shown);
	return shown.map((e, i) => ({
		id: e.id,
		label: labels[i],
		rating: e.rating == null ? null : Number(e.rating)
	}));
}

/** "Album (Deluxe)" → "Deluxe", the plain album → "Original". Editions that
 *  would read the same are told apart by their number of tracks. */
function editionLabels(editions: EditionRow[]): string[] {
	const full = editions[0].name.trim();
	const starts = (name: string, stem: string) => name.toLowerCase().startsWith(stem.toLowerCase());
	const stem = editions.slice(1).some((e) => starts(e.name, full))
		? full
		: full.replace(/\s*[([][^)\]]*[)\]]$/, '') || full;
	const labels = editions.map((e) => {
		if (!starts(e.name, stem)) return e.name;
		const rest = e.name.slice(stem.length).trim();
		const inner = /^[([]([^()[\]]*)[)\]]$/.exec(rest)?.[1] ?? rest.replace(/^[\s:–—-]+/, '');
		return inner || (e.is_base ? 'Original' : `${e.total_tracks ?? e.songs.length} tracks`);
	});
	return labels.map((l, i) =>
		labels.indexOf(l) === labels.lastIndexOf(l)
			? l
			: `${l} · ${editions[i].total_tracks ?? editions[i].songs.length} tracks`
	);
}
