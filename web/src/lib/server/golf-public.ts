/**
 * Everything the public /courses page needs, in one query. It names each field
 * it sends: the exact day, the private note and `location_source` must never
 * reach the browser, so don't select them here (tests/golf.test.ts checks).
 */
import { TOP } from '../golf/highlights.ts';
import type { PublicCourse, PublicGolf, PublicList, PublicPick } from '../golf/public.ts';
import type { List } from '../golf/rankings.ts';

type Query = <T>(text: string) => Promise<T[]>;

interface Row {
	courses: (Omit<PublicCourse, 'ranks'> & { first: boolean })[] | null;
	milestones: PublicGolf['milestones'] | null;
	picks: PublicPick[] | null;
	/** my courses on every edition */
	ranks: { slug: string; list: List; rank: number; newest: boolean }[] | null;
	top100: PublicList | null;
}

// `first` uses the day and the time it was added to find the latest course, but
// only says yes or no. The order stops at the month, so it can't give a day away.
const SQL = `
with editions as (
	select *, row_number() over (partition by list order by start_year desc, id desc) = 1 as newest
	from golf_ranking_editions
),
played as (
	select c.*, rank() over (order by played_year desc, played_month desc nulls last,
		played_day desc nulls last, created_at desc) = 1 as first
	from golf_courses c
)
select
	(select json_agg(json_build_object(
		'slug', c.slug, 'name', c.name, 'formerNames', c.former_names,
		'city', c.city, 'region', c.region, 'country', c.country,
		'lat', c.lat, 'lng', c.lng, 'year', c.played_year, 'month', c.played_month,
		'architects', coalesce((select json_agg(a.name order by ca.position, a.name)
			from golf_course_architects ca join golf_architects a on a.id = ca.architect_id
			where ca.course_id = c.id), '[]'),
		'usOpenYears', c.us_open_years, 'pgaTourSite', c.pga_tour_site,
		'collegeHome', c.college_home, 'closed', c.closed, 'top10', c.top10_rank,
		'photo', c.photo_key, 'aerial', case when not c.aerial_hidden then c.aerial_key end,
		'first', c.first
	) order by c.played_year desc, c.played_month desc nulls last, c.name) from played c) as courses,
	(select json_agg(json_build_object('number', m.number, 'slug', c.slug) order by m.number)
		from golf_milestones m join golf_courses c on c.id = m.course_id) as milestones,
	(select json_agg(json_build_object('name', name, 'city', coalesce(city, ''),
		'region', coalesce(region, ''), 'country', country, 'lat', lat, 'lng', lng)
		order by position desc, id desc)
		from golf_wishlist_picks) as picks,
	(select json_agg(json_build_object('slug', c.slug, 'list', e.list, 'rank', n.rank,
		'newest', e.newest) order by e.list desc)
		from golf_ranking_entries n join editions e on e.id = n.edition_id
		join golf_courses c on c.id = n.course_id) as ranks,
	(select json_build_object('edition', e.edition, 'courses',
		(select json_agg(json_build_object('rank', n.rank, 'name', n.name,
			'city', coalesce(n.city, ''), 'region', coalesce(n.region, ''),
			'lat', n.lat, 'lng', n.lng, 'slug', c.slug)
			order by n.rank)
			from golf_ranking_entries n left join golf_courses c on c.id = n.course_id
			where n.edition_id = e.id))
		from editions e where e.list = 'public' and e.newest) as top100`;

export async function loadPublicGolf(query: Query, now = new Date()): Promise<PublicGolf> {
	const [row] = await query<Row>(SQL);
	const ranks = new Map<string, PublicCourse['ranks']>();
	for (const r of row.ranks ?? []) {
		const mine = ranks.get(r.slug) ?? [];
		ranks.set(r.slug, mine);
		let on = mine.find((x) => x.list === r.list);
		if (!on) mine.push((on = { list: r.list, now: null, best: r.rank }));
		on.best = Math.min(on.best, r.rank);
		if (r.newest) on.now = r.rank;
	}
	// a half-made top 10 stays private
	const ranked = (row.courses ?? []).filter((c) => c.top10).length === TOP;
	const first = (row.courses ?? []).filter((c) => c.first);
	return {
		courses: (row.courses ?? []).map(({ first: _, ...c }) => ({
			...c,
			top10: ranked ? c.top10 : null,
			ranks: ranks.get(c.slug) ?? []
		})),
		latest: first.length === 1 ? first[0].slug : null,
		milestones: row.milestones ?? [],
		picks: row.picks ?? [],
		top100: row.top100?.courses?.length ? row.top100 : null,
		thisYear: Number(
			new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric' }).format(
				now
			)
		)
	};
}
