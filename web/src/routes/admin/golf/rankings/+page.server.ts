import { requireAdmin } from '$lib/server/auth';
import { withPool } from '$lib/server/db';
import { golfAction, jsonFrom } from '$lib/server/golf-actions';
import { loadCourses } from '$lib/server/golf-courses';
import {
	loadEditions,
	loadKnown,
	loadWanted,
	readEdition,
	saveEdition
} from '$lib/server/golf-rankings';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, url }) => {
	await requireAdmin(cookies, url);
	return withPool(async (pool) => {
		const [editions, courses, known, wanted] = await Promise.all([
			loadEditions(pool),
			loadCourses(pool),
			loadKnown(pool),
			loadWanted(pool)
		]);
		return { editions, courses, known, wanted };
	});
};

export const actions: Actions = {
	default: (event) =>
		golfAction(event, async (form) => {
			const edition = readEdition(jsonFrom(form, 'data'));
			return withPool((pool) => saveEdition(pool, edition));
		})
};
