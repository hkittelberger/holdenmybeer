import { error, json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { COOKIE_NAME, tokenValid } from '$lib/server/auth';
import { CourseLookupError, searchCourses } from '$lib/server/course-lookup';
import { withPool } from '$lib/server/db';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies }) => {
	if (!(await tokenValid(cookies.get(COOKIE_NAME))))
		error(401, 'Your login has expired. Log in again in another tab.');

	const q = (url.searchParams.get('q') ?? '').slice(0, 200);
	try {
		const results = await withPool((pool) =>
			searchCourses(pool, q, { url: env.COURSE_LOOKUP_URL })
		);
		return json({ results }, { headers: { 'Cache-Control': 'no-store' } });
	} catch (e) {
		if (e instanceof CourseLookupError) error(502, e.message);
		throw e;
	}
};
