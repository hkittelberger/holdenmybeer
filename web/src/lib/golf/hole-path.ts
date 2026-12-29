/** Where a course sits on the hole: one yard for each, from the tee to the pin. */
import { GOAL } from './public.ts';

export type Points = [number, number][];

/** Course `n`'s place, in the drawing's own units. Past the goal it stays in the hole. */
export function placeOf(points: Points, n: number): { x: number; y: number } {
	const at = (Math.min(Math.max(n, 0), GOAL) / GOAL) * (points.length - 1);
	const i = Math.min(Math.floor(at), points.length - 2);
	const [a, b] = [points[i], points[i + 1]];
	return { x: a[0] + (b[0] - a[0]) * (at - i), y: a[1] + (b[1] - a[1]) * (at - i) };
}

/** A short line across the path at `n`. */
export function tick(points: Points, n: number, length: number): string {
	const [a, b] = [placeOf(points, n - 2), placeOf(points, n + 2)];
	const { x, y } = placeOf(points, n);
	const k = length / 2 / Math.hypot(b.x - a.x, b.y - a.y);
	const [dx, dy] = [(a.y - b.y) * k, (b.x - a.x) * k];
	const p = (v: number) => v.toFixed(1);
	return `M${p(x - dx)} ${p(y - dy)}L${p(x + dx)} ${p(y + dy)}`;
}

/** Keyframes for the ball's roll from the tee to `n`, slowing down, and for the line behind it. */
export function roll(points: Points, n: number, name: string): string {
	const end = placeOf(points, n);
	const steps = Array.from({ length: 21 }, (_, i) => {
		const share = 1 - (1 - i / 20) ** 3;
		const { x, y } = placeOf(points, Math.min(n, GOAL) * share);
		return {
			at: `${i * 5}%`,
			move: `translate(${(x - end.x).toFixed(1)}px,${(y - end.y).toFixed(1)}px)`,
			left: (Math.min(n, GOAL) * (1 - share)).toFixed(1)
		};
	});
	return (
		`@keyframes ${name}-ball{${steps.map((s) => `${s.at}{transform:${s.move}}`).join('')}}` +
		`@keyframes ${name}-line{${steps.map((s) => `${s.at}{stroke-dashoffset:${s.left}}`).join('')}}`
	);
}
