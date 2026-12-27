import { redirect } from '@sveltejs/kit';
import { requireAdmin } from '$lib/server/auth';
import type { PageServerLoad } from './$types';

/** Until the admin home exists (golf build 2), music is the only admin area. */
export const load: PageServerLoad = async ({ cookies, url }) => {
	await requireAdmin(cookies, url);
	redirect(303, '/music/admin/edit');
};
