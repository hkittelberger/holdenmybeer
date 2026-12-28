import { error, json } from '@sveltejs/kit';
import { COOKIE_NAME, tokenValid } from '$lib/server/auth';
import { withPool } from '$lib/server/db';
import { CourseError } from '$lib/server/golf-courses';
import { addPick, readPick, removePick } from '$lib/server/golf-highlights';
import type { RequestHandler } from './$types';

/** `{ add: pick }` or `{ remove: id }`. Each takes effect at once. */
export const POST: RequestHandler = async ({ request, cookies }) => {
	if (!(await tokenValid(cookies.get(COOKIE_NAME))))
		error(401, 'Your login has expired. Log in again in another tab.');
	const { add, remove } = (await request.json().catch(() => null)) ?? {};
	try {
		if (add) {
			const pick = readPick(add);
			return json(await withPool((pool) => addPick(pool, pick)));
		}
		if (!Number.isInteger(remove)) error(400, 'Nothing to do.');
		await withPool((pool) => removePick(pool, remove));
		return json({ removed: true });
	} catch (e) {
		if (e instanceof CourseError) error(400, e.message);
		throw e;
	}
};
