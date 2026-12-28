import { requireAdmin } from '$lib/server/auth';
import { withPool } from '$lib/server/db';
import { golfAction, jsonFrom } from '$lib/server/golf-actions';
import { loadCourses } from '$lib/server/golf-courses';
import { loadTopTen, saveTopTen } from '$lib/server/golf-highlights';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, url }) => {
	await requireAdmin(cookies, url);
	return withPool(async (pool) => {
		const [courses, top] = await Promise.all([loadCourses(pool), loadTopTen(pool)]);
		return { courses, top };
	});
};

export const actions: Actions = {
	default: (event) =>
		golfAction(event, async (form) => {
			await withPool((pool) => saveTopTen(pool, jsonFrom(form, 'data')));
			return { saved: true };
		})
};
