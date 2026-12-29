import { requireAdmin } from '$lib/server/auth';
import { withPool } from '$lib/server/db';
import { photoBucket } from '$lib/server/golf-bucket';
import { courseFrom, golfAction, idsFrom, photoFrom } from '$lib/server/golf-actions';
import { addCourse, loadArchitectNames, loadCourses } from '$lib/server/golf-courses';
import { withPhoto } from '$lib/server/golf-photos';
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
			const added = await withPhoto(photoBucket(event.platform), photoFrom(form), (photo) =>
				withPool((pool) => addCourse(pool, course, idsFrom(form, 'different'), photo))
			);
			return {
				added: { ...added, name: course.name },
				aerial: course.country === 'US' && added.id
			};
		})
};
