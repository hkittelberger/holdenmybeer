import { error } from '@sveltejs/kit';
import { photoBucket } from '$lib/server/golf-bucket';
import { isPhotoKey } from '$lib/server/golf-photos';
import type { RequestHandler } from './$types';

/** Public. A key is never used for a second picture, so browsers can keep it for good. */
export const GET: RequestHandler = async ({ params, platform, request }) => {
	const picture = isPhotoKey(params.key) ? await photoBucket(platform)?.get(params.key) : undefined;
	if (!picture) error(404, 'No such picture');
	const headers = {
		'Cache-Control': 'public, max-age=31536000, immutable',
		ETag: picture.httpEtag
	};
	if (request.headers.get('if-none-match') === picture.httpEtag) {
		await picture.body.cancel();
		return new Response(null, { status: 304, headers });
	}
	return new Response(picture.body, { headers: { ...headers, 'Content-Type': 'image/jpeg' } });
};
