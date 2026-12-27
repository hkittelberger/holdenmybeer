import { error } from '@sveltejs/kit';
import { requireAdmin } from '$lib/server/auth';
import { withPool } from '$lib/server/db';
import { courseFrom, golfAction } from '$lib/server/golf-actions';
import {
	deleteCourse,
	loadArchitectNames,
	loadCourse,
	loadCourses,
	updateCourse
} from '$lib/server/golf-courses';
import type { Actions, PageServerLoad } from './$types';

function courseId(param: string): number {
	if (!/^[1-9]\d{0,8}$/.test(param)) error(404, 'No such course');
	return Number(param);
}

export const load: PageServerLoad = async ({ cookies, url, params }) => {
	await requireAdmin(cookies, url);
	const id = courseId(params.id);
	return withPool(async (pool) => {
		const [course, courses, architects] = await Promise.all([
			loadCourse(pool, id),
			loadCourses(pool),
			loadArchitectNames(pool)
		]);
		if (!course) error(404, 'No such course');
		return { id, course, count: courses.length, architects };
	});
};

export const actions: Actions = {
	save: (event) =>
		golfAction(event, async (form) => {
			const course = courseFrom(form);
			await withPool((pool) => updateCourse(pool, courseId(event.params.id), course));
			return { saved: true };
		}),
	delete: (event) =>
		golfAction(event, async () => {
			await withPool((pool) => deleteCourse(pool, courseId(event.params.id)));
			return { deleted: true };
		})
};
