import { json, error } from '@sveltejs/kit';
import { withPool } from '$lib/server/db';
import type { AlbumBehind } from '../../../+page.server';
import type { RequestHandler } from './$types';

const COUNTED = `(p.source = 'live' or p.ms_played >= 30000)`;
const MS = `(case when p.source = 'live' then p.duration_ms else p.ms_played end)`;
const NY = `(p.played_at at time zone 'America/New_York')`;

export interface ArtistDetail {
	id: string;
	name: string;
	image_url: string | null;
	ratedCount: number;
	lifetimeMinutes: number;
	firstListened: string | null;
	/** years seen live, from the reviews of this artist's albums, oldest first */
	concertYears: number[];
	/** null when the request was for all time */
	year: number | null;
	/** minutes in the requested year, or lifetime minutes for all time */
	yearMinutes: number;
	/** one point per month: the 12 months of `year`, or every month from the
	 *  first listen to the latest month on record for all time */
	monthly: { year: number; month: number; minutes: number; pctOfMonth: number }[];
	byYear: { year: number; minutes: number }[];
	topSongs: {
		uri: string;
		name: string;
		album: string | null;
		cover_url: string | null;
		plays: number;
	}[];
	ratedAlbums: {
		id: string;
		name: string;
		rating: number;
		date_rated: string | null;
		release_date: string | null;
		cover_url: string | null;
		accent_1: string | null;
		accent_2: string | null;
		/** the other album of its package */
		behind: AlbumBehind | null;
	}[];
}

export const GET: RequestHandler = async ({ params, url }) => {
	const id = params.id;
	const allTime = url.searchParams.get('year') === 'all';
	const year = allTime ? 0 : Number(url.searchParams.get('year')) || new Date().getUTCFullYear();
	// all time: no year filter ($2 = 0 never matches, so the year-scoped
	// filters below are swapped out rather than parameterised)
	const inYear = allTime ? 'true' : `extract(year from ${NY}) = $2`;
	const inYear1 = allTime ? 'true' : `extract(year from ${NY}) = $1`;

	return withPool(async (pool) => {
		const [meta, monthly, byYear, monthTotals, top, rated] = await Promise.all([
			pool.query<{
				name: string;
				image_url: string | null;
				lifetime_minutes: string;
				first_listened: string | null;
				year_minutes: string;
				rated_count: string;
			}>(
				`select a.name, a.image_url,
					coalesce(round(sum(${MS}) filter (where ${COUNTED}) / 60000.0), 0)::text as lifetime_minutes,
					to_char(min(${NY}) filter (where ${COUNTED}), 'YYYY-MM-DD')               as first_listened,
					coalesce(round(sum(${MS}) filter (where ${COUNTED}
					   and ${inYear}) / 60000.0), 0)::text                                    as year_minutes,
					(select count(distinct ra.review_id) from review_albums ra
					   join albums al on al.id = ra.album_id
					   where al.primary_artist_id = $1)::text                                as rated_count
				 from artists a
				 left join track_artists ta on ta.artist_id = a.id and ta.role = 'primary'
				 left join plays p on p.track_uri = ta.track_uri
				 where a.id = $1
				 group by a.name, a.image_url`,
				allTime ? [id] : [id, year]
			),
			pool.query<{ year: number; month: number; minutes: string }>(
				`select extract(year from ${NY})::int as year, extract(month from ${NY})::int as month,
					round(sum(${MS}) / 60000.0)::text as minutes
				 from plays p
				 join track_artists ta on ta.track_uri = p.track_uri and ta.role = 'primary'
				 where ta.artist_id = $1 and ${COUNTED} and ${inYear}
				 group by 1, 2`,
				allTime ? [id] : [id, year]
			),
			pool.query<{ year: number; minutes: string }>(
				`select extract(year from ${NY})::int as year,
					round(sum(${MS}) / 60000.0)::text as minutes
				 from plays p
				 join track_artists ta on ta.track_uri = p.track_uri and ta.role = 'primary'
				 where ta.artist_id = $1 and ${COUNTED}
				 group by 1 order by 1`,
				[id]
			),
			pool.query<{ year: number; month: number; minutes: string }>(
				`select extract(year from ${NY})::int as year, extract(month from ${NY})::int as month,
					round(sum(${MS}) / 60000.0)::text as minutes
				 from plays p
				 where ${COUNTED} and ${inYear1}
				 group by 1, 2`,
				allTime ? [] : [year]
			),
			pool.query<{
				uri: string;
				name: string;
				album: string | null;
				cover_url: string | null;
				plays: string;
			}>(
				// one row per song; only versions this artist leads count, so the
				// rows add up to the artist's own minutes
				`with top as (
					select coalesce(t.song_key, p.track_uri) as uri, max(p.track_name) as played_as,
						count(*) as plays
					from plays p
					join track_artists ta on ta.track_uri = p.track_uri and ta.role = 'primary'
					join tracks t on t.uri = p.track_uri
					where ta.artist_id = $1 and ${COUNTED}
					group by 1
					order by count(*) desc, 1
					limit 8
				 )
				 select top.uri, coalesce(s.name, nullif(k.name, ''), top.played_as) as name,
					al.name as album, al.cover_url, top.plays::text as plays
				 from top
				 left join tracks k on k.uri = top.uri
				 left join songs s on s.song_key = top.uri
				 left join albums al on al.id = coalesce(s.home_album_id, k.album_id)
				 order by top.plays desc, top.uri`,
				[id]
			),
			pool.query<{
				id: string;
				name: string;
				rating: string;
				date_rated: string | null;
				release_date: string | null;
				cover_url: string | null;
				accent_1: string | null;
				accent_2: string | null;
				behind: AlbumBehind | null;
				concert_years: number[];
			}>(
				// one row per review: the lead, or this artist's own album in it
				`select * from (
					select distinct on (r.id) r.id as review_id, al.id, al.name, r.rating::text, r.concert_years,
						to_char(r.date_rated, 'YYYY-MM-DD') as date_rated,
						to_char(al.release_date, 'YYYY-MM-DD') as release_date,
						al.cover_url, al.accent_1, al.accent_2,
						(select json_build_object('id', o.id, 'name', o.name, 'artist', coalesce(oa.name, '—'),
							'cover_url', o.cover_url, 'accent_1', o.accent_1, 'accent_2', o.accent_2)
						 from review_albums other
						 join albums o on o.id = other.album_id
						 left join artists oa on oa.id = o.primary_artist_id
						 where other.review_id = r.id and other.role in ('lead', 'package')
							and other.role <> ra.role and ra.role <> 'edition') as behind
					from reviews r
					join review_albums ra on ra.review_id = r.id
					join albums al on al.id = ra.album_id
					where al.primary_artist_id = $1
					order by r.id, ra.position
				 ) one
				 order by rating::numeric desc, review_id`,
				[id]
			)
		]);

		if (meta.rows.length === 0) throw error(404, 'artist not found');
		const m = meta.rows[0];

		const ym = (y: number, mo: number) => y * 12 + (mo - 1);
		const monthMin = new Map(monthly.rows.map((r) => [ym(r.year, r.month), Number(r.minutes)]));
		const totalMin = new Map(monthTotals.rows.map((r) => [ym(r.year, r.month), Number(r.minutes)]));
		// month range: Jan–Dec of the year, or (all time) the artist's first
		// month through the latest month anyone was listened to
		let start = ym(year, 1);
		let end = ym(year, 12);
		if (allTime) {
			const artistKeys = [...monthMin.keys()];
			const allKeys = [...totalMin.keys()];
			start = artistKeys.length ? Math.min(...artistKeys) : 0;
			end = allKeys.length ? Math.max(...allKeys) : start;
		}
		const monthlyOut: ArtistDetail['monthly'] = [];
		for (let k = start; k <= end; k++) {
			const mins = monthMin.get(k) ?? 0;
			const tot = totalMin.get(k) ?? 0;
			monthlyOut.push({
				year: Math.floor(k / 12),
				month: (k % 12) + 1,
				minutes: mins,
				pctOfMonth: tot > 0 ? (mins / tot) * 100 : 0
			});
		}

		const detail: ArtistDetail = {
			id,
			name: m.name,
			image_url: m.image_url,
			ratedCount: Number(m.rated_count),
			lifetimeMinutes: Number(m.lifetime_minutes),
			firstListened: m.first_listened,
			concertYears: [...new Set(rated.rows.flatMap((r) => r.concert_years))].sort((a, b) => a - b),
			year: allTime ? null : year,
			yearMinutes: Number(m.year_minutes),
			monthly: monthlyOut,
			byYear: byYear.rows.map((r) => ({ year: r.year, minutes: Number(r.minutes) })),
			topSongs: top.rows.map((r) => ({
				uri: r.uri,
				name: r.name,
				album: r.album,
				cover_url: r.cover_url,
				plays: Number(r.plays)
			})),
			ratedAlbums: rated.rows.map((r) => ({
				id: r.id,
				name: r.name,
				rating: Number(r.rating),
				date_rated: r.date_rated,
				release_date: r.release_date,
				cover_url: r.cover_url,
				accent_1: r.accent_1,
				accent_2: r.accent_2,
				behind: r.behind
			}))
		};
		// Read-only; brief edge/browser cache. Cloudflare gzip/brotli is automatic.
		return json(detail, {
			headers: { 'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600' }
		});
	});
};
