import { error } from '@sveltejs/kit';
import { requireAdmin } from '$lib/server/auth';
import { withPool } from '$lib/server/db';
import { photoBucket } from '$lib/server/golf-bucket';
import { courseFrom, golfAction, photoFrom } from '$lib/server/golf-actions';
import {
	deleteCourse,
	loadArchitectNames,
	loadCourse,
	loadCourses,
	loadPictures,
	updateCourse
} from '$lib/server/golf-courses';
import { discard, withPhoto } from '$lib/server/golf-photos';
import type { Actions, PageServerLoad } from './$types';

function courseId(param: string): number {
	if (!/^[1-9]\d{0,8}$/.test(param)) error(404, 'No such course');
	return Number(param);
}

export const load: PageServerLoad = async ({ cookies, url, params }) => {
	await requireAdmin(cookies, url);
	const id = courseId(params.id);
	return withPool(async (pool) => {
		const [course, pictures, courses, architects] = await Promise.all([
			loadCourse(pool, id),
			loadPictures(pool, id),
			loadCourses(pool),
			loadArchitectNames(pool)
		]);
		if (!course || !pictures) error(404, 'No such course');
		return { id, course, pictures, count: courses.length, architects };
	});
};

export const actions: Actions = {
	save: (event) =>
		golfAction(event, async (form) => {
			const course = courseFrom(form);
			const id = courseId(event.params.id);
			const bucket = photoBucket(event.platform);
			const { unused, moved } = await withPhoto(bucket, photoFrom(form), (photo) =>
				withPool((pool) =>
					updateCourse(pool, id, course, photo ?? (form.has('removePhoto') ? null : undefined))
				)
			);
			await discard(bucket, unused);
			return { saved: true, aerial: moved && course.country === 'US' && id };
		}),
	delete: (event) =>
		golfAction(event, async () => {
			const files = await withPool((pool) => deleteCourse(pool, courseId(event.params.id)));
			await discard(photoBucket(event.platform), files);
			return { deleted: true };
		})
};
