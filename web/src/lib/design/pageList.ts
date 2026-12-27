/**
 * The page numbers to show, counted from 0. `null` is a gap ("…").
 * Always the first, the last and the current one; its neighbours too if there is room.
 */
export function pageList(page: number, count: number, phone: boolean): (number | null)[] {
	const all = Array.from({ length: count }, (_, i) => i);
	if (count <= (phone ? 5 : 7)) return all;
	const near = phone ? 0 : 1;
	const shown = all.filter(
		(p) =>
			p === 0 || p === count - 1 || Math.abs(p - page) <= near || (page < 2 && p <= (phone ? 1 : 2))
	);
	return shown.flatMap((p, i) => {
		const skipped = i ? p - shown[i - 1] - 1 : 0;
		return skipped === 0 ? [p] : skipped === 1 ? [p - 1, p] : [null, p];
	});
}
