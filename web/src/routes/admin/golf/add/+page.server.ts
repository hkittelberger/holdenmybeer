import { requireAdmin } from '$lib/server/auth';
import { withPool } from '$lib/server/db';
import { courseFrom, golfAction, idsFrom } from '$lib/server/golf-actions';
import { addCourse, loadArchitectNames, loadCourses } from '$lib/server/golf-courses';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, url }) => {
	await requireAdmin(cookies, url);
	return withPool(async (pool) => {
		const [courses, architects] = await Promise.all([loadCourses(pool), loadArchitectNames(pool)]);
		return { courses, architects };
	});
};

export const actions: Actions = {
	default: (event) =>
		golfAction(event, async (form) => {
			const course = courseFrom(form);
			const added = await withPool((pool) => addCourse(pool, course, idsFrom(form, 'different')));
			return { added: { ...added, name: course.name } };
		})
};
