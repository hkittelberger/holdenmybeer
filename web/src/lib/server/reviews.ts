/**
 * Writes to `reviews` and `review_albums` (migration 016). One review covers
 * one or more albums, and an album has at most one review.
 */
import type { Pool, PoolClient } from '@neondatabase/serverless';

export interface RatingInput {
	album_id: string;
	rating: number;
	date_rated: string | null;
	top_songs: string[];
	review_notes: string | null;
}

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

/** Save the review an album belongs to, or file a new one with that album as
 *  its lead. Leaves `showcase_rank` untouched — the wheel editor owns it. */
export async function saveRating(pool: Pool, r: RatingInput): Promise<void> {
	const values = [r.rating, r.date_rated, r.top_songs, r.review_notes];
	await inTransaction(pool, async (db) => {
		const updated = await db.query(
			`update reviews set rating = $1, date_rated = $2, top_songs = $3, review_notes = $4,
			   updated_at = now()
			 where id = (select review_id from review_albums where album_id = $5)`,
			[...values, r.album_id]
		);
		if (updated.rowCount) return;
		const { rows } = await db.query<{ id: number }>(
			`insert into reviews (rating, date_rated, top_songs, review_notes)
			 values ($1, $2, $3, $4) returning id`,
			values
		);
		await db.query(
			`insert into review_albums (album_id, review_id, position, role) values ($1, $2, 0, 'lead')`,
			[r.album_id, rows[0].id]
		);
	});
}

/** Delete the review an album belongs to; every album it covered becomes unrated. */
export async function deleteRating(pool: Pool, albumId: string): Promise<void> {
	await pool.query(
		`delete from reviews where id = (select review_id from review_albums where album_id = $1)`,
		[albumId]
	);
}

/**
 * Set the Top-5 carousel order. `orderedIds` is 0–5 album ids, front first;
 * any album of a review stands for that review.
 * Clears every existing `showcase_rank` first so the unique partial index
 * can't collide mid-update.
 */
export async function setShowcase(pool: Pool, orderedIds: string[]): Promise<void> {
	await inTransaction(pool, async (db) => {
		await db.query(
			`update reviews set showcase_rank = null, updated_at = now()
			 where showcase_rank is not null`
		);
		for (let i = 0; i < orderedIds.length && i < 5; i++) {
			await db.query(
				`update reviews set showcase_rank = $1, updated_at = now()
				 where id = (select review_id from review_albums where album_id = $2)`,
				[i + 1, orderedIds[i]]
			);
		}
	});
}
