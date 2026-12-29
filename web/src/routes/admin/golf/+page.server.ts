import { requireAdmin } from '$lib/server/auth';
import { withPool } from '$lib/server/db';
import { loadCourses } from '$lib/server/golf-courses';
import { newestFirst } from '$lib/golf/course';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, url }) => {
	await requireAdmin(cookies, url);
	return { courses: (await withPool(loadCourses)).sort(newestFirst) };
};
