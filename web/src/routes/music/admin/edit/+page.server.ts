import { fail, redirect } from '@sveltejs/kit';
import { COOKIE_NAME, tokenValid, widenCookie } from '$lib/server/auth';
import { withPool } from '$lib/server/db';
import { savePlaylists, saveSetting, upsertAlbum } from '$lib/server/catalogue-write';
import {
	ReviewConflict,
	ReviewError,
	deleteReview,
	loadReviewRecords,
	regroupIfNew,
	saveReview,
	setShowcase
} from '$lib/server/reviews';
import { loadDecisions, loadReviews } from '$lib/server/song-decisions';
import type { AlbumFull } from '$lib/spotify-types';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
	if (!(await tokenValid(cookies.get(COOKIE_NAME)))) throw redirect(303, '/music/admin');
	widenCookie(cookies);

	return withPool(async (pool) => {
		const yearsQ = pool.query<{ year: number }>(`
			select distinct extract(year from day)::int as year from daily_minutes
			union
			select year from year_playlists
			order by year desc
		`);
		const playlistsQ = pool.query<{ year: number; spotify_url: string }>(
			`select year, spotify_url from year_playlists`
		);
		const settingsQ = pool.query<{ key: string; value: string }>(`select key, value from settings`);

		const [records, yearsR, playlistsR, settingsR, reviews, decisions] = await Promise.all([
			loadReviewRecords(pool),
			yearsQ,
			playlistsQ,
			settingsQ,
			loadReviews(pool),
			loadDecisions(pool)
		]);

		const playlists = new Map(playlistsR.rows.map((p) => [p.year, p.spotify_url]));
		const settings = new Map(settingsR.rows.map((s) => [s.key, s.value]));
		const nowYear = new Date().getFullYear();
		const years = yearsR.rows.map((r) => r.year).filter((y) => y >= 2000 && y <= nowYear);
		if (!years.length) years.push(nowYear);

		return {
			records,
			reviews,
			decisions,
			years,
			playlists: years.map((year) => ({ year, url: playlists.get(year) ?? '' })),
			spotifyProfileUrl: settings.get('spotify_profile_url') ?? ''
		};
	});
};

const asDate = (v: FormDataEntryValue | null): string | null => {
	const s = String(v ?? '').trim();
	return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
};

/** A JSON list from a hidden field; anything unreadable is an empty list. */
const asList = <T>(v: FormDataEntryValue | null, ok: (x: unknown) => x is T): T[] => {
	try {
		const list = JSON.parse(String(v ?? '[]'));
		return Array.isArray(list) ? list.filter(ok) : [];
	} catch {
		return [];
	}
};
const isId = (x: unknown): x is number => Number.isInteger(x);
const isYear = (x: unknown): x is number => isId(x) && x >= 1900 && x <= 2100;
const isText = (x: unknown): x is string => typeof x === 'string' && x !== '';
const isAlbum = (x: unknown): x is AlbumFull => isText((x as AlbumFull | null)?.id);

export const actions: Actions = {
	saveRating: async ({ request, cookies }) => {
		if (!(await tokenValid(cookies.get(COOKIE_NAME)))) return fail(401, { error: 'Locked.' });
		const form = await request.formData();

		const lead = String(form.get('lead') ?? '').trim();
		if (!lead) return fail(400, { scope: 'rating', error: 'Pick an album first.' });
		const back = String(form.get('back') ?? '').trim() || null;
		const editions = asList(form.get('editions'), isText);

		const rating = Number(form.get('rating'));
		if (!(rating >= 0 && rating <= 10) || rating * 2 !== Math.floor(rating * 2)) {
			return fail(400, { scope: 'rating', error: 'Rating must be 0–10 in half steps.' });
		}

		const notes = String(form.get('review_notes') ?? '').trim();
		if (notes.length > 1000) return fail(400, { scope: 'rating', error: 'Notes over 1000 chars.' });

		const topSongs = ['top1', 'top2', 'top3']
			.map((k) => String(form.get(k) ?? '').trim())
			.filter(Boolean);

		try {
			return await withPool(async (pool) => {
				for (const album of asList(form.get('albums_json'), isAlbum))
					if (album.id === lead || album.id === back) await upsertAlbum(pool, album);
				await regroupIfNew(pool, [lead, ...(back ? [back] : [])]);
				try {
					await saveReview(pool, {
						review_id: Number(form.get('review_id')) || null,
						lead,
						back,
						editions,
						replace: asList(form.get('replace'), isId),
						rating,
						date_rated: asDate(form.get('date_rated')),
						top_songs: topSongs,
						review_notes: notes || null,
						concert_years: asList(form.get('concert_years'), isYear)
					});
				} catch (e) {
					if (e instanceof ReviewConflict)
						return fail(409, {
							scope: 'rating',
							error: e.message,
							conflicts: await loadReviewRecords(pool, e.reviews)
						});
					if (e instanceof ReviewError) return fail(400, { scope: 'rating', error: e.message });
					throw e;
				}
				return { scope: 'rating', saved: true };
			});
		} catch (e) {
			return fail(500, { scope: 'rating', error: `Save failed: ${(e as Error).message}` });
		}
	},

	deleteRating: async ({ request, cookies }) => {
		if (!(await tokenValid(cookies.get(COOKIE_NAME)))) return fail(401, { error: 'Locked.' });
		const form = await request.formData();
		const reviewId = Number(form.get('review_id'));
		if (!reviewId) return fail(400, { scope: 'rating', error: 'No review.' });
		try {
			await withPool((pool) => deleteReview(pool, reviewId));
		} catch (e) {
			return fail(500, { scope: 'rating', error: `Delete failed: ${(e as Error).message}` });
		}
		return { scope: 'rating', deleted: true };
	},

	saveWheel: async ({ request, cookies }) => {
		if (!(await tokenValid(cookies.get(COOKIE_NAME)))) return fail(401, { error: 'Locked.' });
		const form = await request.formData();
		const ordered: number[] = [];
		for (let i = 0; i < 5; i++) {
			const id = Number(form.get(`slot${i}`));
			if (id && !ordered.includes(id)) ordered.push(id);
		}
		try {
			await withPool((pool) => setShowcase(pool, ordered));
		} catch (e) {
			return fail(500, { scope: 'wheel', error: `Save failed: ${(e as Error).message}` });
		}
		return { scope: 'wheel', saved: true };
	},

	savePlaylists: async ({ request, cookies }) => {
		if (!(await tokenValid(cookies.get(COOKIE_NAME)))) return fail(401, { error: 'Locked.' });
		const form = await request.formData();
		const entries: { year: number; url: string }[] = [];
		for (const [k, v] of form.entries()) {
			const m = k.match(/^url_(\d{4})$/);
			if (m) entries.push({ year: Number(m[1]), url: String(v) });
		}
		let warnings: string[] = [];
		try {
			warnings = (await withPool((pool) => savePlaylists(pool, entries))).warnings;
		} catch (e) {
			return fail(500, { scope: 'playlists', error: `Save failed: ${(e as Error).message}` });
		}
		return { scope: 'playlists', saved: true, warnings };
	},

	saveProfile: async ({ request, cookies }) => {
		if (!(await tokenValid(cookies.get(COOKIE_NAME)))) return fail(401, { error: 'Locked.' });
		const form = await request.formData();
		const url = String(form.get('spotify_profile_url') ?? '').trim();
		if (url && !/^https:\/\/open\.spotify\.com\//.test(url)) {
			return fail(400, { scope: 'profile', error: 'Must be an open.spotify.com URL.' });
		}
		try {
			await withPool((pool) => saveSetting(pool, 'spotify_profile_url', url));
		} catch (e) {
			return fail(500, { scope: 'profile', error: `Save failed: ${(e as Error).message}` });
		}
		return { scope: 'profile', saved: true };
	}
};
