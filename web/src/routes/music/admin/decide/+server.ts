import { error, json } from '@sveltejs/kit';
import { COOKIE_NAME, tokenValid } from '$lib/server/auth';
import { upsertAlbum } from '$lib/server/catalogue-write';
import { withPool } from '$lib/server/db';
import { DecisionError, applyDecisions } from '$lib/server/song-decisions';
import { SpotifyConfigError, SpotifyDownError, getAlbumFull } from '$lib/server/spotify';
import type { Decision } from '$lib/song-tools';
import type { RequestHandler } from './$types';

const FIELDS: Record<Decision['op'], string[]> = {
	merge: ['song', 'into'],
	keep: ['song', 'against'],
	separate: ['track'],
	link: ['album', 'to'],
	unlink: ['album'],
	base: ['album'],
	copy: ['album', 'to'],
	uncopy: ['album'],
	undo: ['kind', 'at']
};
const isDecision = (d: unknown): d is Decision => {
	if (typeof d !== 'object' || d === null) return false;
	const o = d as Record<string, unknown>;
	const fields = Object.hasOwn(FIELDS, String(o.op)) ? FIELDS[o.op as Decision['op']] : null;
	return !!fields?.every((f) => typeof o[f] === 'string' && o[f] !== '');
};

/**
 * Save curator decisions about songs and editions and regroup right away.
 * `add` is a Spotify album id to bring into the library first (unrated), so
 * an edition that was never played can be linked.
 */
export const POST: RequestHandler = async ({ request, cookies }) => {
	if (!(await tokenValid(cookies.get(COOKIE_NAME)))) throw error(401, 'Locked. Sign in again.');
	// JSON only: a form on another site can't send it
	if (!request.headers.get('content-type')?.startsWith('application/json'))
		throw error(415, 'Expected JSON.');

	const body = (await request.json().catch(() => null)) as {
		decisions?: unknown;
		add?: unknown;
	} | null;
	const decisions = body?.decisions;
	if (!Array.isArray(decisions) || !decisions.length || !decisions.every(isDecision))
		throw error(400, 'Nothing to save.');
	const add = body?.add;
	if (add !== undefined && !(typeof add === 'string' && /^[A-Za-z0-9]{22}$/.test(add)))
		throw error(400, 'Not a Spotify album.');

	try {
		const album = add ? await getAlbumFull(add) : null;
		await withPool(async (pool) => {
			if (album) await upsertAlbum(pool, album);
			await applyDecisions(pool, decisions);
		});
	} catch (e) {
		if (e instanceof DecisionError) throw error(409, e.message);
		if (e instanceof SpotifyConfigError) throw error(503, 'Spotify credentials not configured.');
		if (e instanceof SpotifyDownError)
			throw error(502, "Spotify isn't answering right now. Try again later.");
		throw e;
	}
	return json({ ok: true });
};
