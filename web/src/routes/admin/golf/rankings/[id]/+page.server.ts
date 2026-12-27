import { error } from '@sveltejs/kit';
import { requireAdmin } from '$lib/server/auth';
import { withPool } from '$lib/server/db';
import { golfAction, jsonFrom } from '$lib/server/golf-actions';
import { loadCourses } from '$lib/server/golf-courses';
import {
	deleteEdition,
	loadEditions,
	loadEntries,
	loadKnown,
	updateMatches
} from '$lib/server/golf-rankings';
import type { Actions, PageServerLoad } from './$types';

function editionId(param: string): number {
	if (!/^[1-9]\d{0,8}$/.test(param)) error(404, 'No such edition');
	return Number(param);
}

export const load: PageServerLoad = async ({ cookies, url, params }) => {
	await requireAdmin(cookies, url);
	const id = editionId(params.id);
	return withPool(async (pool) => {
		const [editions, entries, courses, known] = await Promise.all([
			loadEditions(pool),
			loadEntries(pool, id),
			loadCourses(pool),
			loadKnown(pool)
		]);
		const edition = editions.find((e) => e.id === id);
		if (!edition) error(404, 'No such edition');
		return { edition, entries, courses, known };
	});
};

export const actions: Actions = {
	save: (event) =>
		golfAction(event, async (form) => {
			const id = editionId(event.params.id);
			await withPool((pool) => updateMatches(pool, id, jsonFrom(form, 'data')));
			return { saved: true };
		}),
	delete: (event) =>
		golfAction(event, async () => {
			await withPool((pool) => deleteEdition(pool, editionId(event.params.id)));
			return { deleted: true };
		})
};
