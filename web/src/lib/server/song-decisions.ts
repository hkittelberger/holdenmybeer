/**
 * The curator's decisions about songs and editions (migration 015).
 *
 * A decision is one or more rows in `song_overrides` / `edition_overrides`.
 * All rows written by one decision share a `decided_at`, so undoing deletes
 * exactly those. Each batch runs in one transaction: write the rows, regroup
 * with rebuild_songs(), check that every decision came out as asked, and if
 * not, spell it out for the versions that strayed. Nothing half-applied stays.
 */
import type { Pool, PoolClient } from '@neondatabase/serverless';
import type {
	AlbumChoice,
	Decision,
	DecisionLog,
	EditionFamily,
	SongReview,
	SongVersion,
	SongWithVersions
} from '$lib/song-tools';

const COUNTED = `(p.source = 'live' or p.ms_played >= 30000)`;

/** A decision that can't be carried out; the message is for the curator. */
export class DecisionError extends Error {}

// ── applying ───────────────────────────────────────────────────────────────

/** Did it come out right after regrouping? */
interface Check {
	ok: () => Promise<boolean>;
	/** more explicit rows, tried once if it didn't */
	fix?: () => Promise<void>;
}

export async function applyDecisions(pool: Pool, decisions: Decision[]): Promise<void> {
	const client = await pool.connect();
	try {
		await client.query('begin');
		const checks: Check[] = [];
		for (const d of decisions) {
			const check = await write(client, d);
			if (check) checks.push(check);
		}
		await client.query('select rebuild_songs()');

		let fixed = false;
		for (const c of checks)
			if (c.fix && !(await c.ok())) {
				await c.fix();
				fixed = true;
			}
		if (fixed) await client.query('select rebuild_songs()');
		for (const c of checks)
			if (!(await c.ok()))
				throw new DecisionError(
					'That conflicts with another decision. Undo the earlier one first, then try again.'
				);
		await client.query('commit');
	} catch (e) {
		await client.query('rollback');
		if (/would loop back/.test((e as Error).message))
			throw new DecisionError('That would undo another decision. Undo that one first.');
		throw e;
	} finally {
		client.release();
	}
}

async function write(db: PoolClient, d: Decision): Promise<Check | null> {
	const { rows } = await db.query<{ at: string }>(`select clock_timestamp()::text as at`);
	const at = rows[0].at;
	switch (d.op) {
		case 'merge':
			return merge(db, at, d.song, d.into);
		case 'keep':
			return keepSeparate(db, at, d.song, d.against);
		case 'separate':
			return separate(db, at, d.track);
		case 'link':
			return link(db, at, d.album, d.to);
		case 'unlink':
			return unlink(db, at, d.album);
		case 'base':
			return setBase(db, at, d.album);
		case 'copy':
			return sameAlbum(db, at, d.album, d.to);
		case 'uncopy':
			return notACopy(db, at, d.album);
		case 'undo': {
			const table = d.kind === 'song' ? 'song_overrides' : 'edition_overrides';
			await db.query(`delete from ${table} where decided_at = $1::timestamptz`, [d.at]);
			return null;
		}
	}
}

// ── songs ──────────────────────────────────────────────────────────────────

async function songOf(db: PoolClient, uri: string): Promise<string> {
	const { rows } = await db.query<{ key: string }>(
		`select coalesce(song_key, uri) as key from tracks where uri = $1`,
		[uri]
	);
	if (!rows[0]) throw new DecisionError('That song is no longer in the library.');
	return rows[0].key;
}

/** All versions of a song, earliest release first. */
async function versionsOf(db: PoolClient, key: string): Promise<string[]> {
	const { rows } = await db.query<{ uri: string }>(
		`select t.uri from tracks t left join albums al on al.id = t.album_id
		 where t.song_key = $1 or t.uri = $1
		 order by al.release_date nulls last, t.uri`,
		[key]
	);
	return rows.map((r) => r.uri);
}

const place = (db: PoolClient, at: string, uri: string, anchor: string) =>
	db.query(
		`insert into song_overrides (track_uri, anchor_uri, decided_at) values ($1, $2, $3::timestamptz)
		 on conflict (track_uri) do update set
		   anchor_uri = excluded.anchor_uri, decided_at = excluded.decided_at`,
		[uri, anchor, at]
	);

/** The songs these tracks now belong to. */
async function keysOf(db: PoolClient, uris: string[]): Promise<Map<string, string>> {
	const { rows } = await db.query<{ uri: string; song_key: string }>(
		`select uri, song_key from tracks where uri = any($1)`,
		[uris]
	);
	return new Map(rows.map((r) => [r.uri, r.song_key]));
}
const together = (keys: Map<string, string>, uris: string[]) =>
	new Set(uris.map((u) => keys.get(u))).size <= 1;

async function merge(db: PoolClient, at: string, song: string, into: string): Promise<Check> {
	const from = await songOf(db, song);
	const to = await songOf(db, into);
	const all = [...(await versionsOf(db, from)), ...(await versionsOf(db, to))];
	if (from !== to) await place(db, at, from, to);
	return {
		ok: async () => together(await keysOf(db, all), all),
		fix: async () => {
			const keys = await keysOf(db, all);
			for (const u of all) if (u !== to && keys.get(u) !== keys.get(to)) await place(db, at, u, to);
		}
	};
}

/** Pin a song to itself. A pinned track attracts nothing by itself, so its
 *  other versions are told to stay with it. */
async function pin(db: PoolClient, at: string, key: string, versions: string[]): Promise<void> {
	await place(db, at, key, key);
	for (const u of versions)
		if (u !== key)
			await db.query(
				`insert into song_overrides (track_uri, anchor_uri, decided_at)
				 values ($1, $2, $3::timestamptz) on conflict (track_uri) do nothing`,
				[u, key, at]
			);
}

async function keepSeparate(
	db: PoolClient,
	at: string,
	song: string,
	against: string
): Promise<Check> {
	const a = await songOf(db, song);
	const b = await songOf(db, against);
	if (a === b) throw new DecisionError('Those two are already merged. Separate them instead.');
	const as = await versionsOf(db, a);
	const bs = await versionsOf(db, b);
	await pin(db, at, a, as);
	return {
		ok: async () => {
			const keys = await keysOf(db, [...as, ...bs]);
			return together(keys, as) && together(keys, bs) && keys.get(a) !== keys.get(b);
		},
		fix: () => pin(db, at, b, bs)
	};
}

/** Take one version out of its song; the rest stay together. */
async function separate(db: PoolClient, at: string, track: string): Promise<Check | null> {
	const key = await songOf(db, track);
	const rest = (await versionsOf(db, key)).filter((u) => u !== track);
	if (rest.length === 0) return null;

	let anchor = key;
	if (track === key) {
		// the song was built around this version, so build it around another
		const { rows } = await db.query<{ track_uri: string }>(
			`select track_uri from song_overrides where track_uri = any($1)`,
			[rest]
		);
		const decided = new Set(rows.map((r) => r.track_uri));
		anchor = rest.find((u) => !decided.has(u)) ?? rest[0];
		await db.query(`delete from song_overrides where track_uri = $1`, [anchor]);
	}
	await place(db, at, track, track);
	await db.query(
		`update song_overrides set anchor_uri = $2 where anchor_uri = $1 and track_uri not in ($1, $2)`,
		[track, anchor]
	);
	return {
		ok: async () => {
			const keys = await keysOf(db, [track, ...rest]);
			return together(keys, rest) && keys.get(track) !== keys.get(rest[0]);
		},
		fix: async () => {
			for (const u of rest) if (u !== anchor) await place(db, at, u, anchor);
		}
	};
}

// ── editions ───────────────────────────────────────────────────────────────

interface Placed {
	id: string;
	grp: string; // the copy that stands for this album
	fam: string; // the base edition
	rated: boolean;
	released: string | null;
}

async function albumsLike(db: PoolClient, where: string, args: unknown[]): Promise<Placed[]> {
	const { rows } = await db.query<Placed>(
		`select * from (
			select al.id, coalesce(canonical_id, al.id) as grp, coalesce(family_key, canonical_id, al.id) as fam,
				exists (select 1 from review_albums r where r.album_id = al.id) as rated,
				to_char(release_date, 'YYYY-MM-DD') as released
			from albums al) a
		 where ${where} order by released nulls last, id`,
		args
	);
	return rows;
}
async function albumAt(db: PoolClient, id: string): Promise<Placed> {
	const [a] = await albumsLike(db, 'id = $1', [id]);
	if (!a) throw new DecisionError('That album is no longer in the library.');
	return a;
}
const copiesOf = (db: PoolClient, grp: string) => albumsLike(db, 'grp = $1', [grp]);
const unique = (xs: string[]) => [...new Set(xs)];

/** Set some columns of an album's override row, leaving its others alone. */
async function decide(
	db: PoolClient,
	at: string,
	album: string,
	set: { family_album_id?: string | null; is_base?: boolean; copy_of?: string | null }
): Promise<void> {
	const cols = Object.keys(set);
	await db.query(
		`insert into edition_overrides (album_id, decided_at, ${cols.join(', ')})
		 values ($1, $2::timestamptz, ${cols.map((_, i) => `$${i + 3}`).join(', ')})
		 on conflict (album_id) do update set decided_at = excluded.decided_at,
		   ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}`,
		[album, at, ...Object.values(set)]
	);
}
const dropEmptyRows = (db: PoolClient) =>
	db.query(
		`delete from edition_overrides where family_album_id is null and copy_of is null and not is_base`
	);

async function link(db: PoolClient, at: string, album: string, to: string): Promise<Check | null> {
	const a = await albumAt(db, album);
	const b = await albumAt(db, to);
	if (a.fam === b.fam) return null;
	await decide(db, at, a.grp, { family_album_id: b.grp, is_base: false });
	return {
		ok: async () => (await albumAt(db, a.id)).fam === (await albumAt(db, b.id)).fam
	};
}

async function unlink(db: PoolClient, at: string, album: string): Promise<Check | null> {
	const a = await albumAt(db, album);
	const others = unique((await albumsLike(db, 'fam = $1', [a.fam])).map((x) => x.grp)).filter(
		(g) => g !== a.grp
	);
	if (others.length === 0) return null;
	// whatever was linked to this album stays with the rest
	const lead = others.includes(a.fam) ? a.fam : others[0];
	const mine = (await copiesOf(db, a.grp)).map((x) => x.id);
	await db.query(
		`update edition_overrides set family_album_id = null where album_id = $1 and family_album_id <> album_id`,
		[lead]
	);
	await db.query(
		`update edition_overrides set family_album_id = $1
		 where family_album_id = any($2) and album_id <> $1 and not (album_id = any($2))`,
		[lead, mine]
	);
	await decide(db, at, a.grp, { family_album_id: a.grp, is_base: false });
	await dropEmptyRows(db);
	return {
		ok: async () => {
			const fams = unique((await albumsLike(db, 'id = any($1)', [others])).map((x) => x.fam));
			return fams.length === 1 && fams[0] !== (await albumAt(db, a.id)).fam;
		},
		fix: async () => {
			for (const g of others) if (g !== lead) await decide(db, at, g, { family_album_id: lead });
		}
	};
}

async function setBase(db: PoolClient, at: string, album: string): Promise<Check> {
	const a = await albumAt(db, album);
	const family = (await albumsLike(db, 'fam = $1', [a.fam])).map((x) => x.id);
	await db.query(`update edition_overrides set is_base = false where album_id = any($1)`, [family]);
	await decide(db, at, a.grp, { is_base: true });
	await dropEmptyRows(db);
	return {
		ok: async () => {
			const now = await albumAt(db, a.id);
			return now.fam === now.grp;
		}
	};
}

/** Two releases of one album. The rated one stands for it, else the later one. */
async function sameAlbum(
	db: PoolClient,
	at: string,
	album: string,
	to: string
): Promise<Check | null> {
	const one = await copiesOf(db, (await albumAt(db, album)).grp);
	const two = await copiesOf(db, (await albumAt(db, to)).grp);
	if (one[0].grp === two[0].grp) return null;
	const weight = (xs: Placed[]) =>
		(xs.some((x) => x.rated) ? '1' : '0') + (xs.find((x) => x.id === x.grp)?.released ?? '');
	const [kept, folded] = weight(one) > weight(two) ? [one, two] : [two, one];
	const target = kept[0].grp;
	// a link between the two has nothing left to say
	await db.query(
		`update edition_overrides set family_album_id = null
		 where album_id = any($1) and family_album_id = any($2)`,
		[kept.map((x) => x.id), folded.map((x) => x.id)]
	);
	for (const x of folded)
		await decide(db, at, x.id, { copy_of: target, family_album_id: null, is_base: false });
	await dropEmptyRows(db);
	const all = [...kept, ...folded].map((x) => x.id);
	return {
		ok: async () =>
			unique((await albumsLike(db, 'id = any($1)', [all])).map((x) => x.grp)).length === 1
	};
}

async function notACopy(db: PoolClient, at: string, album: string): Promise<Check | null> {
	const a = await albumAt(db, album);
	const others = (await copiesOf(db, a.grp)).filter((x) => x.id !== a.id).map((x) => x.id);
	if (others.length === 0) return null;
	const lead = others.includes(a.grp) ? a.grp : others[others.length - 1]; // the latest
	await db.query(
		`update edition_overrides set copy_of = null where album_id = $1 and copy_of <> album_id`,
		[lead]
	);
	await db.query(
		`update edition_overrides set copy_of = $2 where copy_of = $1 and album_id not in ($1, $2)`,
		[a.id, lead]
	);
	await decide(db, at, a.id, { copy_of: a.id });
	await dropEmptyRows(db);
	return {
		ok: async () => {
			const grps = unique((await albumsLike(db, 'id = any($1)', [others])).map((x) => x.grp));
			return grps.length === 1 && grps[0] !== (await albumAt(db, a.id)).grp;
		},
		fix: async () => {
			for (const o of others) if (o !== lead) await decide(db, at, o, { copy_of: lead });
		}
	};
}

// ── reading ────────────────────────────────────────────────────────────────

/** Every version of these songs, with its own play count, most played first. */
async function loadVersions(pool: Pool, keys: string[]): Promise<Map<string, SongVersion[]>> {
	const { rows } = await pool.query<SongVersion & { song: string }>(
		`select coalesce(t.song_key, t.uri) as song, t.uri,
			coalesce(nullif(t.name, ''), '(no title)') as name, ar.name as artist,
			al.name as album, al.cover_url, to_char(al.release_date, 'YYYY') as year, t.duration_ms,
			(select count(*)::int from plays p where p.track_uri = t.uri and ${COUNTED}) as plays
		 from tracks t
		 left join albums al on al.id = t.album_id
		 left join track_artists ta on ta.track_uri = t.uri and ta.role = 'primary'
		 left join artists ar on ar.id = ta.artist_id
		 where t.song_key = any($1) or (t.song_key is null and t.uri = any($1))
		 order by plays desc, al.release_date, t.uri`,
		[keys]
	);
	const out = new Map<string, SongVersion[]>();
	for (const { song, ...v } of rows) out.set(song, [...(out.get(song) ?? []), v]);
	return out;
}

/** Uncertain matches, most played first. */
export async function loadReviews(pool: Pool): Promise<SongReview[]> {
	const { rows } = await pool.query<{ song_key: string; against_key: string; reason: string }>(
		`select song_key, against_key, reason from song_reviews`
	);
	if (rows.length === 0) return [];
	const versions = await loadVersions(
		pool,
		unique(rows.flatMap((r) => [r.song_key, r.against_key]))
	);
	const side = (key: string) => {
		const all = versions.get(key) ?? [];
		// compare the versions the match was judged on
		const shown = all.find((v) => v.uri === key) ?? all[0];
		return shown && { ...shown, plays: all.reduce((n, v) => n + v.plays, 0), releases: all.length };
	};
	return rows
		.flatMap((r) => {
			const song = side(r.song_key);
			const against = side(r.against_key);
			return song && against
				? [{ key: r.song_key, against_key: r.against_key, reason: r.reason, song, against }]
				: [];
		})
		.sort(
			(a, b) =>
				b.song.plays + b.against.plays - (a.song.plays + a.against.plays) ||
				(a.key < b.key ? -1 : 1)
		);
}

/** Songs by title, artist or album. Without a query: the most played merged ones. */
export async function searchSongs(pool: Pool, query: string): Promise<SongWithVersions[]> {
	const q = query.trim().toLowerCase();
	const { rows } = await pool.query<{ key: string; name: string; artist: string | null }>(
		`with found as (
			select s.song_key, s.name, ar.name as artist
			from songs s left join artists ar on ar.id = s.primary_artist_id
			where case when $1 = ''
				then exists (select 1 from tracks t where t.song_key = s.song_key and t.uri <> s.song_key)
				else exists (
					select 1 from tracks t left join albums al on al.id = t.album_id
					where t.song_key = s.song_key
						and strpos(lower(concat_ws(' ', t.name, ar.name, al.name)), $1) > 0)
				end
		 )
		 select f.song_key as key, f.name, f.artist
		 from found f
		 join tracks t on t.song_key = f.song_key
		 left join plays p on p.track_uri = t.uri and ${COUNTED}
		 group by f.song_key, f.name, f.artist
		 order by lower(f.name) = $1 desc, count(p.id) desc, f.song_key
		 limit 20`,
		[q]
	);
	const versions = await loadVersions(
		pool,
		rows.map((r) => r.key)
	);
	return rows.map((r) => ({ ...r, versions: versions.get(r.key) ?? [] }));
}

export async function searchLibraryAlbums(pool: Pool, query: string): Promise<AlbumChoice[]> {
	const q = query.trim().toLowerCase();
	if (q.length < 2) return [];
	const { rows } = await pool.query<AlbumChoice>(
		`select al.id, al.name, ar.name as artist, al.cover_url,
			to_char(al.release_date, 'YYYY') as year, al.total_tracks
		 from albums al
		 left join artists ar on ar.id = al.primary_artist_id
		 left join yearly_album_minutes y on y.album_id = al.id
		 where coalesce(al.canonical_id, al.id) = al.id
			and strpos(lower(concat_ws(' ', al.name, ar.name)), $1) > 0
		 group by al.id, ar.name
		 order by coalesce(sum(y.minutes), 0) desc, al.name, al.id
		 limit 12`,
		[q]
	);
	return rows;
}

/** An album's editions, base first, each with the copies folded into it. */
export async function loadFamily(pool: Pool, id: string): Promise<EditionFamily | null> {
	const { rows } = await pool.query<
		AlbumChoice & { grp: string; fam: string; rating: string | null }
	>(
		`select al.id, al.name, ar.name as artist, al.cover_url,
			to_char(al.release_date, 'YYYY') as year, al.total_tracks, r.rating::text,
			coalesce(al.canonical_id, al.id) as grp,
			coalesce(al.family_key, al.canonical_id, al.id) as fam
		 from albums al
		 left join artists ar on ar.id = al.primary_artist_id
		 left join review_albums ra on ra.album_id = al.id
		 left join reviews r on r.id = ra.review_id
		 where coalesce(al.family_key, al.canonical_id, al.id) =
			(select coalesce(family_key, canonical_id, id) from albums where id = $1)
		 order by al.release_date, al.id`,
		[id]
	);
	const me = rows.find((r) => r.id === id);
	if (!me) return null;
	const editions = rows
		.filter((r) => r.id === r.grp)
		.map(({ grp, fam, rating, ...a }) => {
			const copies = rows.filter((r) => r.grp === grp);
			const rated = rating ?? copies.find((c) => c.rating != null)?.rating ?? null;
			return {
				...a,
				is_base: grp === fam,
				rating: rated == null ? null : Number(rated),
				copies: copies
					.filter((c) => c.id !== grp)
					.map((c) => ({ id: c.id, name: c.name, year: c.year, total_tracks: c.total_tracks }))
			};
		})
		.sort((x, y) => Number(y.is_base) - Number(x.is_base));
	return { id: me.grp, editions };
}

/** Every manual decision still in force, newest first. */
export async function loadDecisions(pool: Pool): Promise<DecisionLog[]> {
	const [songsR, editionsR] = await Promise.all([
		pool.query<{ at: string; self: boolean; name: string; anchor: string }>(
			`select o.decided_at::text as at, o.track_uri = o.anchor_uri as self,
				coalesce('“' || t.name || '”' || coalesce(' (' || al.name || ')', ''), o.track_uri) as name,
				coalesce('“' || t2.name || '”' || coalesce(' (' || al2.name || ')', ''), o.anchor_uri) as anchor
			 from song_overrides o
			 left join tracks t on t.uri = o.track_uri
			 left join albums al on al.id = t.album_id
			 left join tracks t2 on t2.uri = o.anchor_uri
			 left join albums al2 on al2.id = t2.album_id
			 order by o.decided_at desc, o.track_uri`
		),
		pool.query<{
			at: string;
			name: string;
			is_base: boolean;
			alone: boolean | null;
			family: string | null;
			original: boolean | null;
			copy: string | null;
		}>(
			`select o.decided_at::text as at, coalesce(al.name, o.album_id) as name, o.is_base,
				o.family_album_id = o.album_id as alone, coalesce(f.name, o.family_album_id) as family,
				o.copy_of = o.album_id as original, coalesce(c.name, o.copy_of) as copy
			 from edition_overrides o
			 left join albums al on al.id = o.album_id
			 left join albums f on f.id = o.family_album_id
			 left join albums c on c.id = o.copy_of
			 order by o.decided_at desc, o.album_id`
		)
	]);
	const byTime = <T extends { at: string }>(rows: T[]) => {
		const out = new Map<string, T[]>();
		for (const r of rows) out.set(r.at, [...(out.get(r.at) ?? []), r]);
		return [...out];
	};
	const songs = byTime(songsR.rows).map(([at, rows]): DecisionLog => {
		const alone = rows.filter((r) => r.self);
		const more = rows.length > 1 ? ` and ${rows.length - 1} more` : '';
		return {
			kind: 'song',
			at,
			text: alone.length
				? `Kept separate: ${alone.map((r) => r.name).join(' and ')}`
				: `Merged ${rows[0].name}${more} into ${rows[0].anchor}`
		};
	});
	const editions = byTime(editionsR.rows).map(([at, rows]): DecisionLog => {
		const parts = (r: (typeof rows)[number]) => [
			r.alone && 'not an edition of another album',
			r.alone === false && `an edition of “${r.family}”`,
			r.is_base && 'the base edition',
			r.original && 'not a copy of another release',
			r.original === false && `the same album as “${r.copy}”`
		];
		return {
			kind: 'edition',
			at,
			text: rows.map((r) => `“${r.name}”: ${parts(r).filter(Boolean).join(', ')}`).join('; ')
		};
	});
	return [...songs, ...editions].sort((a, b) => (a.at < b.at ? 1 : -1));
}
