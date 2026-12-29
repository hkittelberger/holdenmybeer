/** What saving courses and rankings share. */
import type { Pool, PoolClient } from '@neondatabase/serverless';

/** A save that can't be carried out; the message is for the curator. */
export class CourseError extends Error {}

/** All of it, or none. */
export async function transaction<T>(pool: Pool, work: (db: PoolClient) => Promise<T>): Promise<T> {
	const client = await pool.connect();
	try {
		await client.query('begin');
		const out = await work(client);
		await client.query('commit');
		return out;
	} catch (e) {
		await client.query('rollback');
		throw e;
	} finally {
		client.release();
	}
}
