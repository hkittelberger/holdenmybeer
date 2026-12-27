import { error, json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { COOKIE_NAME, tokenValid } from '$lib/server/auth';
import { CourseLookupError, searchCourses } from '$lib/server/course-lookup';
import { withPool } from '$lib/server/db';
import { CourseError } from '$lib/server/golf-courses';
import { findNextPlace, setPlace } from '$lib/server/golf-rankings';
import type { RequestHandler } from './$types';

/**
 * With a course and coordinates: saves them. Otherwise looks up the next
 * course without a position, one a request, so it can stop and carry on.
 */
export const POST: RequestHandler = async ({ request, cookies }) => {
	if (!(await tokenValid(cookies.get(COOKIE_NAME))))
		error(401, 'Your login has expired. Log in again in another tab.');
	const { key, lat, lng } = (await request.json().catch(() => null)) ?? {};
	try {
		return await withPool(async (pool) => {
			if (typeof key === 'string') {
				if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) error(400, 'Those aren’t coordinates.');
				await setPlace(pool, key, { lat: Number(lat), lng: Number(lng) });
				return json({ saved: true });
			}
			const next = await findNextPlace(pool, (text, city, enough) =>
				searchCourses(pool, text, { city, enough, url: env.COURSE_LOOKUP_URL })
			);
			return json({ next: next ?? null });
		});
	} catch (e) {
		if (e instanceof CourseLookupError) error(502, e.message);
		if (e instanceof CourseError) error(404, e.message);
		throw e;
	}
};
