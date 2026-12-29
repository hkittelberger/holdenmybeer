import { requireAdmin } from '$lib/server/auth';
import { withPool } from '$lib/server/db';
import { loadSummary } from '$lib/server/golf-highlights';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, url }) => {
	await requireAdmin(cookies, url);
	return { summary: await withPool(loadSummary) };
};
