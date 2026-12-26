/**
 * `reviews` and `review_albums` (migration 016): one review covers one or more
 * albums, and an album has at most one review. Everything the curator's rating
 * form reads and writes goes through here.
 */
import type { Pool, PoolClient } from '@neondatabase/serverless';
import type { AlbumRole, ReviewRecord } from '$lib/review-types';
import type { AlbumFull } from '$lib/spotify-types';

/** the copy that stands for an album, and its base edition */
const GRP = `coalesce(al.canonical_id, al.id)`;
const FAM = `coalesce(al.family_key, al.canonical_id, al.id)`;

/** A save that can't be carried out; the message is for the curator. */
export class ReviewError extends Error {}

/** An album already has a review that nobody agreed to replace. */
export class ReviewConflict extends Error {
	reviews: number[];
	constructor(reviews: number[]) {
		super('One of these albums already has a review of its own.');
		this.reviews = reviews;
	}
}

// ── reading ────────────────────────────────────────────────────────────────

/** Albums from our own tables, in the shape the form gets from Spotify. */
export async function loadStoredAlbums(pool: Pool, ids: string[]): Promise<AlbumFull[]> {
	const [albumsR, tracksR] = await Promise.all([
		pool.query<Omit<AlbumFull, 'tracks'>>(
			`select al.id, al.uri, al.name, coalesce(ar.name, '—') as artist,
				coalesce(ar.id, '') as artist_id, coalesce(ar.uri, '') as artist_uri, al.cover_url,
				to_char(al.release_date, 'YYYY-MM-DD') as release_date, al.total_tracks,
				coalesce(al.total_duration_ms, 0) as total_duration_ms
			 from albums al left join artists ar on ar.id = al.primary_artist_id
			 where al.id = any($1)`,
			[ids]
		),
		pool.query<AlbumFull['tracks'][number] & { album_id: string }>(
			`select album_id, uri, coalesce(id, '') as id, name, coalesce(duration_ms, 0) as duration_ms,
				track_number, disc_number
			 from tracks where album_id = any($1)
			 order by coalesce(disc_number, 1), coalesce(track_number, 999), uri`,
			[ids]
		)
	]);
	return albumsR.rows.map((a) => ({
		...a,
		tracks: tracksR.rows.filter((t) => t.album_id === a.id).map(({ album_id: _, ...t }) => t)
	}));
}

/** Every review, best first, or only the ones asked for. */
export async function loadReviewRecords(
	pool: Pool,
	only: number[] | null = null
): Promise<ReviewRecord[]> {
	const [reviewsR, linksR] = await Promise.all([
		pool.query<Omit<ReviewRecord, 'albums' | 'rating' | 'top_songs'> & Raw>(
			`select r.id, r.rating::text, to_char(r.date_rated, 'YYYY-MM-DD') as date_rated,
				r.review_notes, r.showcase_rank, r.concert_years,
				(select json_agg(json_build_object('uri', u.uri, 'name', nullif(t.name, '')) order by u.n)
				 from unnest(r.top_songs) with ordinality u(uri, n)
				 left join tracks t on t.uri = u.uri) as top_songs
			 from reviews r where $1::int[] is null or r.id = any($1)
			 order by r.rating desc, r.id`,
			[only]
		),
		pool.query<{ review_id: number; album_id: string; role: AlbumRole }>(
			`select review_id, album_id, role from review_albums
			 where $1::int[] is null or review_id = any($1) order by review_id, position`,
			[only]
		)
	]);
	const albums = new Map(
		(
			await loadStoredAlbums(
				pool,
				linksR.rows.map((l) => l.album_id)
			)
		).map((a) => [a.id, a])
	);
	return reviewsR.rows.map((r) => ({
		...r,
		rating: Number(r.rating),
		top_songs: r.top_songs ?? [],
		albums: linksR.rows
			.filter((l) => l.review_id === r.id)
			.map((l) => ({ ...albums.get(l.album_id)!, role: l.role }))
	}));
}
interface Raw {
	rating: string;
	top_songs: ReviewRecord['top_songs'] | null;
}

/** The review an album belongs to, found through any copy of that album. */
export async function loadReviewOf(pool: Pool, albumId: string): Promise<ReviewRecord | null> {
	const { rows } = await pool.query<{ review_id: number }>(
		`select ra.review_id from review_albums ra join albums al on al.id = ra.album_id
		 where al.id = $1 or ${GRP} = (select ${GRP} from albums al where al.id = $1)
		 order by al.id = $1 desc, ra.review_id limit 1`,
		[albumId]
	);
	return rows.length ? (await loadReviewRecords(pool, [rows[0].review_id]))[0] : null;
}

// ── writing ────────────────────────────────────────────────────────────────

/** Run `fn` in one transaction: all of it is saved, or none of it. */
async function inTransaction<T>(pool: Pool, fn: (db: PoolClient) => Promise<T>): Promise<T> {
	const client = await pool.connect();
	try {
		await client.query('begin');
		const out = await fn(client);
		await client.query('commit');
		return out;
	} catch (e) {
		await client.query('rollback');
		throw e;
	} finally {
		client.release();
	}
}

/** Albums new to the library aren't grouped with their copies and editions
 *  yet, and the checks in saveReview need that. */
export async function regroupIfNew(pool: Pool, albumIds: string[]): Promise<void> {
	const { rows } = await pool.query(
		`select 1 from albums where id = any($1) and canonical_id is null limit 1`,
		[albumIds]
	);
	if (rows.length) await pool.query('select rebuild_songs()');
}

export interface ReviewInput {
	/** the review being edited; null files a new one */
	review_id: number | null;
	/** the album whose cover is in front */
	lead: string;
	/** the album packaged with it */
	back: string | null;
	/** other editions of either that get the same score */
	editions: string[];
	/** reviews the curator agreed to replace */
	replace: number[];
	rating: number;
	date_rated: string | null;
	top_songs: string[];
	review_notes: string | null;
	concert_years: number[];
}

/**
 * Save a review together with the albums it covers. Throws ReviewConflict,
 * changing nothing, if an album being added has a review not in `replace`.
 * Leaves `showcase_rank` untouched: the wheel editor owns it.
 */
export async function saveReview(pool: Pool, r: ReviewInput): Promise<void> {
	const ids = [r.lead, ...(r.back ? [r.back] : []), ...r.editions];
	if (new Set(ids).size < ids.length) throw new ReviewError('The same album is in there twice.');

	await inTransaction(pool, async (db) => {
		await db.query(`select pg_advisory_xact_lock(hashtext('save_review'))`);
		const { rows: found } = await db.query<{ id: string; name: string; grp: string; fam: string }>(
			`select al.id, al.name, ${GRP} as grp, ${FAM} as fam from albums al where al.id = any($1)`,
			[ids]
		);
		const at = new Map(found.map((a) => [a.id, a]));
		if (at.size < ids.length) throw new ReviewError('That album is not in the library.');

		let reviewId = r.review_id;
		const current = new Set<string>();
		if (reviewId !== null) {
			const { rows } = await db.query<{ album_id: string }>(
				`select album_id from review_albums where review_id = $1`,
				[reviewId]
			);
			if (!rows.length) throw new ReviewError('That review no longer exists. Look it up again.');
			for (const l of rows) current.add(l.album_id);
		}

		// Only albums being added are checked, so that a later change to how
		// albums are grouped never blocks editing a review that already exists.
		const added = ids.filter((id) => !current.has(id));
		for (const id of added) {
			const a = at.get(id)!;
			const twin = ids.find((o) => o !== id && at.get(o)!.grp === a.grp);
			if (twin) throw new ReviewError(`“${a.name}” is in there twice, as two releases.`);
			if (id === r.back && a.fam === at.get(r.lead)!.fam)
				throw new ReviewError(
					'Those are two editions of one album. Use “Also apply this score to” instead.'
				);
			if (
				r.editions.includes(id) &&
				a.fam !== at.get(r.lead)!.fam &&
				a.fam !== (r.back && at.get(r.back)!.fam)
			)
				throw new ReviewError(`“${a.name}” is not an edition of an album in this review.`);
		}

		const groups = added.map((id) => at.get(id)!.grp);
		const { rows: others } = await db.query<{ review_id: number }>(
			`select distinct ra.review_id from review_albums ra join albums al on al.id = ra.album_id
			 where ${GRP} = any($1) and ra.review_id is distinct from $2::int`,
			[groups, reviewId]
		);
		const refused = others.map((o) => o.review_id).filter((id) => !r.replace.includes(id));
		if (refused.length) throw new ReviewConflict(refused);
		for (const o of others) await takeFrom(db, o.review_id, groups);

		const values = [
			r.rating,
			r.date_rated,
			[...new Set(r.top_songs)],
			r.review_notes,
			[...new Set(r.concert_years)].sort((a, b) => b - a)
		];
		if (reviewId === null) {
			const { rows } = await db.query<{ id: number }>(
				`insert into reviews (rating, date_rated, top_songs, review_notes, concert_years)
				 values ($1, $2, $3, $4, $5) returning id`,
				values
			);
			reviewId = rows[0].id;
		} else {
			await db.query(
				`update reviews set rating = $1, date_rated = $2, top_songs = $3, review_notes = $4,
				   concert_years = $5, updated_at = now()
				 where id = $6`,
				[...values, reviewId]
			);
			await db.query(`delete from review_albums where review_id = $1`, [reviewId]);
		}
		const roles = ids.map((id) => (id === r.lead ? 'lead' : id === r.back ? 'package' : 'edition'));
		await db.query(
			`insert into review_albums (album_id, review_id, position, role)
			 select id, $1, n - 1, role from unnest($2::text[], $3::text[]) with ordinality x(id, role, n)`,
			[reviewId, ids, roles]
		);
		await dropStrayPicks(db, reviewId);
	});
}

/** Take albums out of a review. It goes with its last album; otherwise the
 *  next album in line leads it. */
async function takeFrom(db: PoolClient, reviewId: number, groups: string[]): Promise<void> {
	await db.query(
		`delete from review_albums ra using albums al
		 where al.id = ra.album_id and ra.review_id = $1 and ${GRP} = any($2)`,
		[reviewId, groups]
	);
	const { rows: left } = await db.query<{ album_id: string; role: AlbumRole }>(
		`delete from review_albums where review_id = $1 returning album_id, role`,
		[reviewId]
	);
	if (!left.length) {
		await db.query(`delete from reviews where id = $1`, [reviewId]);
		return;
	}
	const order: AlbumRole[] = ['lead', 'package', 'edition'];
	left.sort((x, y) => order.indexOf(x.role) - order.indexOf(y.role));
	for (const [i, l] of left.entries())
		await db.query(
			`insert into review_albums (album_id, review_id, position, role) values ($1, $2, $3, $4)`,
			[l.album_id, reviewId, i, i === 0 ? 'lead' : l.role]
		);
	await db.query(`update reviews set updated_at = now() where id = $1`, [reviewId]);
	await dropStrayPicks(db, reviewId);
}

/** Clear top songs that are on none of the review's albums. A track with no
 *  known album is kept: it can't be shown to belong elsewhere. */
async function dropStrayPicks(db: PoolClient, reviewId: number): Promise<void> {
	await db.query(
		`with mine as (
			select t.uri, coalesce(t.song_key, t.uri) as song
			from tracks t join albums al on al.id = t.album_id
			where ${GRP} in (select ${GRP} from review_albums ra join albums al on al.id = ra.album_id
			                 where ra.review_id = $1)
		 )
		 update reviews r set top_songs = (
			select coalesce(array_agg(u.uri order by u.n), '{}')
			from unnest(r.top_songs) with ordinality u(uri, n)
			left join tracks t on t.uri = u.uri
			where t.album_id is null or coalesce(t.song_key, t.uri) in (select song from mine)
		 )
		 where r.id = $1 and r.top_songs is not null`,
		[reviewId]
	);
}

/** Delete a review; every album it covered becomes unrated. */
export async function deleteReview(pool: Pool, reviewId: number): Promise<void> {
	await pool.query(`delete from reviews where id = $1`, [reviewId]);
}

/**
 * Set the Top-5 carousel order. `orderedIds` is 0–5 review ids, front first.
 * Clears every existing `showcase_rank` first so the unique partial index
 * can't collide mid-update.
 */
export async function setShowcase(pool: Pool, orderedIds: number[]): Promise<void> {
	await inTransaction(pool, async (db) => {
		await db.query(
			`update reviews set showcase_rank = null, updated_at = now()
			 where showcase_rank is not null`
		);
		for (let i = 0; i < orderedIds.length && i < 5; i++) {
			await db.query(`update reviews set showcase_rank = $1, updated_at = now() where id = $2`, [
				i + 1,
				orderedIds[i]
			]);
		}
	});
}
