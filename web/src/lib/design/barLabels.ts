import { fmt } from './tokens';

/** 1,165 → "1.2k", 96,198 → "96k" */
const short = (n: number): string =>
	n < 1000 ? fmt(n) : n < 9950 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n / 1000)}k`;

/**
 * Numbers above a row of equal bars: in full if they all fit side by side,
 * else shortened, else only for the bar that matters. `key` is that bar's index.
 */
export function barLabels(
	values: number[],
	chartWidth: number,
	charWidth: number,
	key: number
): string[] {
	const room = chartWidth / values.length - 2; // a small gap between neighbours
	const fits = (labels: string[]) => labels.every((l) => l.length * charWidth <= room);
	const full = values.map(fmt);
	if (fits(full)) return full;
	const shortened = values.map(short);
	if (fits(shortened)) return shortened;
	return shortened.map((l, i) => (i === key ? l : ''));
}
