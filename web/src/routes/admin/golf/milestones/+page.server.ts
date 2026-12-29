import { requireAdmin } from '$lib/server/auth';
import { withPool } from '$lib/server/db';
import { golfAction, jsonFrom } from '$lib/server/golf-actions';
import { loadCourses } from '$lib/server/golf-courses';
import { loadMilestones, saveMilestones } from '$lib/server/golf-highlights';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, url }) => {
	await requireAdmin(cookies, url);
	return withPool(async (pool) => {
		const [courses, milestones] = await Promise.all([loadCourses(pool), loadMilestones(pool)]);
		return { courses, milestones };
	});
};

export const actions: Actions = {
	default: (event) =>
		golfAction(event, async (form) => {
			await withPool((pool) => saveMilestones(pool, jsonFrom(form, 'data')));
			return { saved: true };
		})
};
