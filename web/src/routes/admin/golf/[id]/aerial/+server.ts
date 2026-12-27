import { error, json } from '@sveltejs/kit';
import { COOKIE_NAME, tokenValid } from '$lib/server/auth';
import { withPool } from '$lib/server/db';
import { photoBucket } from '$lib/server/golf-bucket';
import { CourseGone } from '$lib/server/golf-courses';
import { AerialError, refreshAerial } from '$lib/server/golf-photos';
import type { RequestHandler } from './$types';

/** Its own request, sent after the course has saved, so a slow picture can't hold up a save. */
export const POST: RequestHandler = async ({ params, cookies, platform }) => {
	if (!(await tokenValid(cookies.get(COOKIE_NAME))))
		error(401, 'Your login has expired. Log in again in another tab.');
	if (!/^[1-9]\d{0,8}$/.test(params.id)) error(404, 'No such course');
	try {
		const key = await withPool((pool) =>
			refreshAerial(pool, photoBucket(platform), Number(params.id))
		);
		return json({ key });
	} catch (e) {
		if (e instanceof AerialError) error(502, e.message);
		if (e instanceof CourseGone) error(404, e.message);
		throw e;
	}
};
