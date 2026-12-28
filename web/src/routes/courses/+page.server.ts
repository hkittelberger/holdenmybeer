import { q } from '$lib/server/db';
import { loadPublicGolf } from '$lib/server/golf-public';
import { STATE_SHAPES } from '$lib/server/state-shapes';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const golf = await loadPublicGolf(q);
	// only the outlines the board draws
	const played = new Set(golf.courses.filter((c) => c.country === 'US').map((c) => c.region));
	const shapes = Object.fromEntries(Object.entries(STATE_SHAPES).filter(([id]) => played.has(id)));
	return { ...golf, shapes };
};
