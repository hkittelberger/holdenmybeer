/** A course's badges. Ranks come only from the Golf Digest lists. */
import type { PublicCourse } from './public.ts';

/** The ones to filter by, as they are written in the address. */
export const BADGES = {
	public: 'Top 100 Public',
	us: 'US Top 100',
	former: 'Former Top 100',
	'us-open': 'US Open',
	'pga-tour': 'PGA Tour site',
	college: 'College home',
	closed: 'Closed'
} as const;
export type BadgeKind = keyof typeof BADGES;
export const isBadge = (text: string): text is BadgeKind => Object.hasOwn(BADGES, text);

export interface Badge {
	kind: BadgeKind;
	text: string;
	/** `#10`, in bold after the text */
	rank?: string;
}

type Course = Pick<
	PublicCourse,
	'ranks' | 'usOpenYears' | 'pgaTourSite' | 'collegeHome' | 'closed'
>;

export function badgesOf(c: Course): Badge[] {
	const ranks = c.ranks.map(({ list, now }): Badge => {
		const isPublic = list === 'public';
		if (now === null)
			return { kind: 'former', text: isPublic ? 'Former Top 100 Public' : 'Former US Top 100' };
		return isPublic
			? { kind: 'public', text: 'Public', rank: `#${now}` }
			: { kind: 'us', text: 'US', rank: `#${now}` };
	});
	const rest: (Badge | false)[] = [
		c.usOpenYears.length > 0 && { kind: 'us-open', text: `US Open ${c.usOpenYears.join(', ')}` },
		c.pgaTourSite && { kind: 'pga-tour', text: 'PGA Tour site' },
		c.collegeHome !== null && { kind: 'college', text: 'College home course' },
		c.closed && { kind: 'closed', text: 'Closed' }
	];
	return [...ranks, ...rest.filter((b) => b !== false)];
}
