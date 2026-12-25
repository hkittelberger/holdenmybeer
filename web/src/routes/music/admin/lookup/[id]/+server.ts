import { error, json } from '@sveltejs/kit';
import { COOKIE_NAME, tokenValid } from '$lib/server/auth';
import { SpotifyConfigError, SpotifyDownError, getAlbumFull } from '$lib/server/spotify';
import { withPool } from '$lib/server/db';
import { loadReviewOf, loadStoredAlbums } from '$lib/server/reviews';
import type { RequestHandler } from './$types';

/**
 * Full Spotify album (tracklist included) for the "add an album" autofill,
 * plus the review it already belongs to, if any, so the form opens that one.
 *
 * The tracklist call (`/v1/albums/{id}`) shares this app's small quota with
 * the BP2 backfill, so it can be temporarily rate-locked. The album then comes
 * from our own tables, or is null when it isn't in the library: the client
 * falls back to the search hit, which is enough to file a rating.
 */
export const GET: RequestHandler = async ({ params, cookies }) => {
	if (!(await tokenValid(cookies.get(COOKIE_NAME)))) throw error(401, 'locked');

	const [existing, [stored]] = await withPool((pool) =>
		Promise.all([loadReviewOf(pool, params.id), loadStoredAlbums(pool, [params.id])])
	);

	const noStore = { 'Cache-Control': 'no-store' };
	try {
		return json(
			{ album: await getAlbumFull(params.id), existing, fromSpotify: true },
			{ headers: noStore }
		);
	} catch (e) {
		if (e instanceof SpotifyConfigError) throw error(503, 'Spotify credentials not configured.');
		if (e instanceof SpotifyDownError) {
			return json({ album: stored ?? null, existing, fromSpotify: false }, { headers: noStore });
		}
		throw e;
	}
};
