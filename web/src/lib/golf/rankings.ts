/** Golf Digest's lists: reading a pasted one, and finding my courses in it. */
import { nameKey, plain } from './course.ts';
import { STATES } from './places.ts';

export type List = 'public' | 'overall';
export const LISTS: Record<List, { short: string; title: string }> = {
	public: { short: 'Public', title: '100 Greatest Public' },
	overall: { short: 'All courses', title: '100 Greatest, all courses' }
};
export const LENGTH = 100;

export interface Ranked {
	rank: number;
	name: string;
	city: string;
	/** a US state: `WI` */
	region: string;
}

// ── editions ───────────────────────────────────────────────────────────────

/** The first year of "2025-26" or "2027"; null when it is neither. */
export function startYear(edition: string): number | null {
	const m = edition.match(/^((?:19|20)\d\d)(?:-(\d\d))?$/);
	if (!m) return null;
	const year = Number(m[1]);
	return m[2] && Number(m[2]) !== (year + 1) % 100 ? null : year;
}

/** What the next one is probably called. */
export const nextEdition = (newest: number): string =>
	`${newest + 2}-${String((newest + 3) % 100).padStart(2, '0')}`;

/** Golf Digest makes a new list every two years. */
export function maybeReplaced(
	newest: { list: List; edition: string; startYear: number }[],
	year: number
): string[] {
	return newest
		.filter((e) => year - e.startYear >= 2)
		.map(
			(e) =>
				`The ${e.edition} ${e.list === 'public' ? 'public list' : 'list of all courses'} may have been replaced. Check Golf Digest.`
		);
}

// ── reading a pasted list ──────────────────────────────────────────────────

/** As newspapers shorten them: Ore., Calif. The two-letter ones work anyway. */
const PRESS: Record<string, string> = {
	ala: 'AL', ariz: 'AZ', ark: 'AR', calif: 'CA', colo: 'CO', conn: 'CT', del: 'DE', fla: 'FL',
	ill: 'IL', ind: 'IN', kan: 'KS', mass: 'MA', mich: 'MI', minn: 'MN', miss: 'MS', mont: 'MT',
	neb: 'NE', nev: 'NV', okla: 'OK', ore: 'OR', penn: 'PA', tenn: 'TN', tex: 'TX', wash: 'WA',
	wis: 'WI', wyo: 'WY'
}; // prettier-ignore
const STATE_BY_NAME = new Map(
	Object.entries(STATES).flatMap(([code, name]) => [
		[plain(name), code],
		[code.toLowerCase(), code]
	])
);
function stateCode(text: string): string {
	const s = plain(text);
	return STATE_BY_NAME.get(s) ?? PRESS[s] ?? '';
}

/** "Erin Hills, Hartford, WI" in parts, or "Hartford, WI" with no name. */
function splitPlace(text: string): { before: string[]; region: string } {
	const parts = text.split(',').map((p) => p.trim());
	const region = parts.length > 1 ? stateCode(parts.at(-1)!) : '';
	return region ? { before: parts.slice(0, -1), region } : { before: [text], region: '' };
}

const RANK = /^#?(\d{1,3})[.)](?!\d)\s*/;
/** Where it was last time: (11), (NR), (New) */
const LAST_TIME = /^\((?:\d|nr\b|new\b|n\/a|[-–—])[^)]*\)\s*/i;

export interface Reading {
	/** in rank order, once each */
	ranked: Ranked[];
	missing: number[];
	repeated: number[];
	/** ranks without a state, so they can't be matched */
	placeless: number[];
}

/**
 * Either one course on each line (`10. Erin Hills, WI`), or text copied from
 * Golf Digest's page: `10. (11) Erin Hills`, `Hartford, WI` on a later line,
 * and other text around them, which is ignored.
 */
export function readList(text: string): Reading {
	const found: Ranked[] = [];
	let open: Ranked | null = null;
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.replace(/\s+/g, ' ').trim();
		if (!line) continue;
		const m = line.match(RANK);
		const rank = Number(m?.[1]);
		const isRank = m && rank >= 1 && rank <= LENGTH;
		if (isRank) {
			open = { rank, name: '', city: '', region: '' };
			found.push(open);
		}
		if (!open || open.region) continue;
		const rest = isRank ? line.slice(m[0].length).replace(LAST_TIME, '') : line;
		if (!rest) continue;
		const { before, region } = splitPlace(rest);
		if (!open.name) {
			// "Name, City, ST" or "Name, ST"
			if (before.length > 1 && region) open.city = before.pop()!;
			open.name = before.join(', ');
			open.region = region;
		} else if (region && before.length === 1 && before[0].length <= 40) {
			open.city = before[0];
			open.region = region;
		}
	}

	const count = new Map<number, number>();
	for (const r of found) count.set(r.rank, (count.get(r.rank) ?? 0) + 1);
	const ranked = [...count.keys()]
		.map((rank) => found.find((r) => r.rank === rank && r.name)!)
		.filter(Boolean)
		.sort((a, b) => a.rank - b.rank);
	const read = new Set(ranked.map((r) => r.rank));
	return {
		ranked,
		missing: Array.from({ length: LENGTH }, (_, i) => i + 1).filter((n) => !read.has(n)),
		repeated: [...count].flatMap(([rank, n]) => (n > 1 ? [rank] : [])).sort((a, b) => a - b),
		placeless: ranked.filter((r) => !r.region).map((r) => r.rank)
	};
}

// ── comparing names ────────────────────────────────────────────────────────

const words = (name: string): Set<string> => new Set(nameKey(name).split(' ').filter(Boolean));
const within = (a: Set<string>, b: Set<string>) => [...a].every((w) => b.has(w));
const same = (a: Set<string>, b: Set<string>) => a.size === b.size && within(a, b);

/** One course under slightly different spellings: "Winged Foot: West", "Winged Foot: West Course". */
export const rankedKey = (r: { name: string; region: string }): string =>
	`${[...words(r.name)].sort().join(' ')}|${r.region}`;

/**
 * How surely two names mean one course, from 0 to 3, for courses in one state.
 * 3: the same words. 2: the list puts the resort first ("Big Cedar Lodge:
 * Ozarks National"). 1: one name is part of the other, by more than its city.
 */
export function likeness(listed: { name: string; city: string }, name: string): 0 | 1 | 2 | 3 {
	const a = words(listed.name);
	const b = words(name);
	if (same(a, b)) return 3;
	const [resort, course] = listed.name.split(/:\s+/);
	if (course && same(words(course), b)) return 2;
	if (course && same(words(resort), b)) return 1;
	const [small, big] = a.size < b.size ? [a, b] : [b, a];
	const city = new Set(plain(listed.city).split(' '));
	return within(small, big) && [...small].some((w) => !city.has(w)) ? 1 : 0;
}

// ── finding my courses ─────────────────────────────────────────────────────

export interface Mine {
	id: number;
	name: string;
	formerNames: string[];
	city: string;
	region: string;
	country: string;
}

export interface Match {
	/** certain, without asking */
	sure: number | null;
	/** worth asking about, best first */
	maybe: number[];
}

/** `known`: what earlier editions were matched to, by `rankedKey`. */
export function matchList(
	ranked: Ranked[],
	mine: Mine[],
	known: Map<string, number> = new Map()
): Map<number, Match> {
	const ids = new Set(mine.map((c) => c.id));
	const scored = ranked.map((r) => {
		const before = known.get(rankedKey(r));
		if (before !== undefined && ids.has(before)) return { r, sure: [before], maybe: [] };
		const near = mine
			.filter((c) => c.country === 'US' && c.region === r.region)
			.map((c) => ({
				id: c.id,
				like: Math.max(...[c.name, ...c.formerNames].map((n) => likeness(r, n))),
				city: !r.city || plain(r.city) === plain(c.city)
			}))
			.filter((c) => c.like > 0)
			.sort((a, b) => b.like - a.like || Number(b.city) - Number(a.city));
		return {
			r,
			sure: near.filter((c) => c.like >= 2 && c.city).map((c) => c.id),
			maybe: near.map((c) => c.id)
		};
	});

	// one course can hold only one rank, so two claims on it are a question
	const claims = new Map<number, number>();
	for (const s of scored)
		if (s.sure.length === 1) claims.set(s.sure[0], (claims.get(s.sure[0]) ?? 0) + 1);
	const settled = (s: { sure: number[] }) => s.sure.length === 1 && claims.get(s.sure[0]) === 1;
	const taken = new Set(scored.filter(settled).map((s) => s.sure[0]));
	return new Map(
		scored.map((s) => [
			s.r.rank,
			settled(s)
				? { sure: s.sure[0], maybe: [] }
				: {
						sure: null,
						maybe: [...new Set([...s.sure, ...s.maybe])].filter((id) => !taken.has(id))
					}
		])
	);
}
