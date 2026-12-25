import { error, json } from '@sveltejs/kit';
import { COOKIE_NAME, tokenValid } from '$lib/server/auth';
import { withPool } from '$lib/server/db';
import { loadFamily, searchLibraryAlbums, searchSongs } from '$lib/server/song-decisions';
import { loadReviewOf } from '$lib/server/reviews';
import type { RequestHandler } from './$types';

/** Lookups for the curator's tools: ?songs=<text>, ?albums=<text>,
 *  ?family=<album id> or ?review=<album id>. */
export const GET: RequestHandler = async ({ url, cookies }) => {
	if (!(await tokenValid(cookies.get(COOKIE_NAME)))) throw error(401, 'Locked. Sign in again.');
	const songs = url.searchParams.get('songs');
	const albums = url.searchParams.get('albums');
	const family = url.searchParams.get('family');
	const review = url.searchParams.get('review');
	const body = await withPool(async (pool) => {
		if (songs !== null) return searchSongs(pool, songs);
		if (albums !== null) return searchLibraryAlbums(pool, albums);
		if (family !== null) return loadFamily(pool, family);
		if (review !== null) return { review: await loadReviewOf(pool, review) };
		return null;
	});
	if (body === null) throw error(404, 'Not found.');
	return json(body, { headers: { 'Cache-Control': 'no-store' } });
};
