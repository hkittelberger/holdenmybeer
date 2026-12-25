import { COOKIE_NAME, tokenValid } from '$lib/server/auth';
import type { LayoutServerLoad } from './$types';

/** Only decides whether curator shortcuts are shown; every admin route checks
 *  the cookie for itself. */
export const load: LayoutServerLoad = async ({ cookies }) => ({
	isAdmin: await tokenValid(cookies.get(COOKIE_NAME))
});
