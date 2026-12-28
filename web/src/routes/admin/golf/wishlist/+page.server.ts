import { requireAdmin } from '$lib/server/auth';
import { withPool } from '$lib/server/db';
import { loadPicks } from '$lib/server/golf-highlights';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, url }) => {
	await requireAdmin(cookies, url);
	return { picks: await withPool(loadPicks) };
};
