import { q } from '$lib/server/db';
import { loadPublicGolf } from '$lib/server/golf-public';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => loadPublicGolf(q);
