<!-- The goal as a golf hole: one yard for each course, the ball at the last one. -->
<script lang="ts">
	import HoleDesktop, * as desktop from './HoleDesktop.svelte';
	import HolePhone, * as phone from './HolePhone.svelte';
	import { DESKTOP, PHONE } from './hole-points';
	import { placeOf, roll, tick, type Points } from './hole-path';
	import { GOAL } from './public';

	export interface Marked {
		number: number;
		/** null: nobody can say which one it was */
		name: string | null;
		when: string;
	}

	let {
		played,
		latest,
		milestones = [],
		pace = ''
	}: {
		played: number;
		/** the newest course, shown on the ball */
		latest: Marked | null;
		milestones?: Marked[];
		pace?: string;
	} = $props();

	interface Hole {
		name: string;
		width: number;
		height: number;
		line: string;
		points: Points;
		ball: number;
		/** where each number sits from its place on the line: in pixels, then in drawing units */
		labels: Record<number, [number, number, number?, number?]>;
		tick: number;
	}
	const HOLES: { desktop: Hole; phone: Hole } = {
		desktop: {
			name: 'hole-desktop',
			width: desktop.width,
			height: desktop.height,
			line: desktop.line,
			points: DESKTOP,
			ball: 8.5,
			labels: {
				1: [-22, 21], 50: [-17, 18], 100: [18, -15], 200: [-6, 21],
				300: [1, 9, 2, 14], 400: [5, 9, 7, 12], 500: [0, 0, 92, 10]
			}, // prettier-ignore
			tick: 27
		},
		phone: {
			name: 'hole-phone',
			width: phone.width,
			height: phone.height,
			line: phone.line,
			points: PHONE,
			ball: 7,
			labels: {
				1: [12, 17], 50: [12, 14], 100: [-16, -14], 200: [21, 10],
				300: [14, 0, 10, -1], 400: [10, -9, 8, -5], 500: [0, 0, 6, -46]
			}, // prettier-ignore
			tick: 19
		}
	};

	const left = $derived(Math.max(0, GOAL - played));
	const label = $derived(
		`A par 5 from above that bends left, after the 13th at Augusta National. ` +
			(left
				? `The ball lies ${played} yards from the tee with ${left} to the pin.`
				: 'The ball is in the hole.')
	);

	// "209 of 500" follows the ball until it would reach the trees by the green.
	// From there it stays, and the ball's line starts below it.
	const TEXT = { from: 400, to: 444, width: 360, bottom: 100 };
	const ballAt = $derived(placeOf(DESKTOP, played));
	const textLeft = $derived(Math.min(TEXT.to, Math.max(TEXT.from, ballAt.x + 14)));
	const leader = $derived.by(() => {
		if (!played || ballAt.x > textLeft + TEXT.width || ballAt.x < textLeft - 40) return null;
		const top = ballAt.x > textLeft - 8 ? TEXT.bottom : 8;
		return { top, bottom: ballAt.y - 11 };
	});

	const passed = $derived(milestones.filter((m) => m.number <= played));
	/** the ball replaces a milestone it is lying on */
	const marks = $derived(passed.filter((m) => m.number !== played));

	// ── the cards ──
	let hover = $state<string | null>(null);
	let pinned = $state<string | null>(null);
	const enter = (e: PointerEvent, key: string) => {
		if (e.pointerType === 'mouse') hover = key;
	};
</script>

<svelte:head>
	{#if played}
		{@html `<style>${Object.values(HOLES)
			.map((h) => roll(h.points, played, h.name))
			.join('')}</style>`}
	{/if}
</svelte:head>

{#snippet lines(h: Hole)}
	{@const ball = placeOf(h.points, played)}
	{@const pin = placeOf(h.points, GOAL)}
	<path d={h.line} class="stroke-ink" stroke-width="1" stroke-dasharray="4 5" />
	<path
		d="{tick(h.points, 300, h.tick)}{tick(h.points, 400, h.tick)}"
		class="stroke-ink"
		stroke-width="1.25"
	/>
	{#if played}
		<path
			d={h.line}
			pathLength={GOAL}
			class="line stroke-copper"
			stroke-width="3"
			stroke-dasharray="{Math.min(played, GOAL)} {GOAL * 2}"
			stroke-linecap="butt"
			style:animation-name="{h.name}-line"
		/>
	{/if}
	<circle cx={pin.x} cy={pin.y} r="4.5" class="fill-raised stroke-ink" stroke-width="1.25" />
	{#if h.name === 'hole-desktop' && leader}
		<path
			d="M{ballAt.x} {leader.top}V{leader.bottom}"
			class="stroke-ink"
			stroke-width="1"
			vector-effect="non-scaling-stroke"
		/>
	{/if}
	{#each marks as m (m.number)}
		{@const p = placeOf(h.points, m.number)}
		<circle
			cx={p.x}
			cy={p.y}
			r="5"
			class="stroke-ink {hover === `${h.name}${m.number}` || pinned === `${h.name}${m.number}`
				? 'fill-ink'
				: 'fill-raised'}"
			stroke-width="1.5"
		/>
	{/each}
	{#if played}
		<circle
			cx={ball.x}
			cy={ball.y}
			r={h.ball}
			class="ball fill-copper stroke-raised"
			stroke-width="2.5"
			style:animation-name="{h.name}-ball"
		/>
	{/if}
{/snippet}

<!-- A mark's button. `gap`: how far the next one is, in drawing units; when they
     are too close for two 44px targets, each gives way to its own side. -->
{#snippet mark(h: Hole, m: Marked, isBall: boolean, neighbour: number | null)}
	{@const p = placeOf(h.points, m.number)}
	{@const key = h.name + m.number}
	{@const q = neighbour === null ? null : placeOf(h.points, neighbour)}
	{@const gap = q ? Math.hypot(p.x - q.x, p.y - q.y) : 0}
	{@const push = q && gap ? `max(0px, 22px - ${((gap / h.width) * 50).toFixed(2)}cqw)` : '0px'}
	{@const open = hover === key || pinned === key}
	{@const title = `Course ${m.number}${isBall ? ', my latest' : ''}`}
	{@const right = p.x < h.width * 0.45}
	{@const below = p.y < h.height * 0.35}
	<div
		class="absolute size-0 {open ? 'z-20' : 'z-10'}"
		style="left:{(p.x / h.width) * 100}%; top:{(p.y / h.height) * 100}%"
	>
		<button
			type="button"
			aria-label="{title}: {m.name ? `${m.name}, ` : ''}{m.when}"
			aria-expanded={open}
			onpointerenter={(e) => enter(e, key)}
			onpointerleave={() => (hover = null)}
			onclick={() => (pinned = pinned === key ? null : key)}
			onblur={() => (pinned = null)}
			onkeydown={(e) => {
				if (e.key === 'Escape') pinned = hover = null;
			}}
			class="absolute -top-[22px] -left-[22px] size-11 rounded-full"
			style={q && gap
				? `transform:translate(calc(${push} * ${((p.x - q.x) / gap).toFixed(3)}), calc(${push} * ${((p.y - q.y) / gap).toFixed(3)}))`
				: undefined}
		></button>
		<span
			aria-hidden="true"
			class="focus-ring pointer-events-none absolute -top-3 -left-3 size-6 rounded-full"
		></span>
		{#if isBall && h.name === 'hole-desktop' && leader}
			<!-- the line up from the ball shows the same card -->
			<span
				aria-hidden="true"
				onpointerenter={(e) => enter(e, key)}
				onpointerleave={() => (hover = null)}
				class="absolute bottom-[22px] -left-2.5 w-5"
				style="height:max(0px, {(((leader.bottom - leader.top + 11) / h.width) * 100).toFixed(
					2
				)}cqw - 22px)"
			></span>
		{/if}
		{#if open}
			<span
				aria-hidden="true"
				class="pointer-events-none absolute flex w-[172px] flex-col gap-[5px] rounded-[3px] border border-border bg-raised px-3 pt-2.5 pb-[11px] text-left shadow-[0_14px_30px_rgb(from_var(--color-shade)_r_g_b_/_.2)] {right
					? 'left-[18px]'
					: 'right-[18px]'} {below ? 'top-3' : 'bottom-3'}"
			>
				<span class="u-caps font-mono text-[10px] leading-3 tracking-[0.14em] text-ink-faint"
					>Course {m.number}{isBall ? ' · latest' : ''}</span
				>
				{#if m.name}
					<span
						class="font-display text-[15px] leading-[18px] font-semibold tracking-[0.02em] text-ink"
						>{m.name}</span
					>
				{/if}
				<span class="font-mono text-[11px] leading-[14px] text-ink-muted">{m.when}</span>
			</span>
		{/if}
	</div>
{/snippet}

{#snippet marksOn(h: Hole)}
	{@const near = marks.at(-1)?.number ?? null}
	{@const shown = [300, 400, 500, ...marks.map((m) => m.number)]}
	{#each shown as n (n)}
		{@const p = placeOf(h.points, n)}
		{@const [dx, dy, ux = 0, uy = 0] = h.labels[n] ?? [16, -14]}
		{@const cqw = (v: number) => `${((v / h.width) * 100).toFixed(2)}cqw`}
		<span
			aria-hidden="true"
			class="absolute font-mono text-[12px] leading-none tracking-[0.04em] text-ink"
			style="left:{(p.x / h.width) * 100}%; top:{(p.y / h.height) *
				100}%; transform:translate(-50%,-50%) translate({dx}px,{dy}px) translate({cqw(ux)},{cqw(
				uy
			)})">{n}</span
		>
	{/each}
	{#each marks as m (m.number)}{@render mark(h, m, false, m.number === near ? played : null)}{/each}
	{#if latest && played}{@render mark(h, latest, true, near)}{/if}
{/snippet}

<!-- The numbers are read once, here: both drawings leave them to this line. -->
<p class="sr-only">
	{played} of {GOAL} courses played, {left} to the pin. Each yard is one course.
</p>

<div class="mat bg-paper">
	<!-- 780px and up -->
	<div class="@container relative max-[780px]:hidden">
		<HoleDesktop {label}>{@render lines(HOLES.desktop)}</HoleDesktop>
		<div
			aria-hidden="true"
			class="absolute whitespace-nowrap text-ink"
			style="left:{(textLeft / desktop.width) * 100}%; top:-1%"
		>
			<p class="flex items-baseline font-mono leading-none tracking-[-0.02em]">
				<span class="text-[clamp(44px,6.34cqw,72px)] font-medium">{played}</span>
				<span class="ml-[0.35em] text-[clamp(22px,3.17cqw,36px)] text-ink-muted">of {GOAL}</span>
				<span class="ml-4 text-[clamp(11px,1.15cqw,13px)] tracking-[0.14em]">PLAYED</span>
			</p>
			<p class="mt-[0.3em] ml-1 text-[clamp(13px,1.33cqw,15px)] leading-5 text-ink-muted">
				Each yard is one course
			</p>
		</div>
		<div
			class="absolute whitespace-nowrap text-ink"
			style="left:{(786 / desktop.width) * 100}%; top:{(361 / desktop.height) * 100}%"
		>
			<p aria-hidden="true" class="flex items-baseline font-mono leading-none tracking-[-0.02em]">
				<span class="text-[clamp(44px,6.34cqw,72px)] font-medium">{left}</span>
				<span class="ml-4 text-[clamp(11px,1.15cqw,13px)] tracking-[0.14em]">TO THE PIN</span>
			</p>
			<p class="mt-[0.3em] ml-1 text-[clamp(13px,1.33cqw,15px)] leading-5 text-ink-muted">{pace}</p>
		</div>
		{@render marksOn(HOLES.desktop)}
	</div>

	<!-- phones -->
	<div class="min-[780px]:hidden">
		<div aria-hidden="true" class="flex items-start justify-between font-mono text-ink">
			<div>
				<p class="flex items-baseline leading-none tracking-[-0.02em] whitespace-nowrap">
					<span class="text-[clamp(52px,16.4vw,64px)] font-medium">{played}</span>
					<span class="ml-2 text-[clamp(20px,6.4vw,25px)] text-ink-muted">of {GOAL}</span>
				</p>
				<p class="mt-1 text-[11px] leading-none tracking-[0.12em]">PLAYED</p>
			</div>
			<div class="text-right">
				<p class="text-[clamp(52px,16.4vw,64px)] leading-none font-medium tracking-[-0.02em]">
					{left}
				</p>
				<p class="mt-1 text-[11px] leading-none tracking-[0.12em]">TO THE PIN</p>
			</div>
		</div>
		<!-- capped, or it would be three screens tall just under 780px -->
		<div class="@container relative mx-auto mt-4 max-w-[480px]">
			<HolePhone {label}>{@render lines(HOLES.phone)}</HolePhone>
			{@render marksOn(HOLES.phone)}
		</div>
		<p class="mt-3 text-[15px] leading-5 text-ink-muted">{pace}</p>
	</div>
</div>

<style>
	:global(.ball),
	:global(.line) {
		animation-duration: 0.9s;
		animation-timing-function: linear;
		animation-fill-mode: both;
	}
	/* the ring goes on the mark, not on its larger tap area */
	button:focus-visible {
		outline: none;
	}
	button:focus-visible + .focus-ring {
		outline: 2px solid var(--color-copper);
		outline-offset: 2px;
	}
	@media (prefers-reduced-motion: reduce) {
		:global(.ball),
		:global(.line) {
			animation: none !important;
		}
	}
</style>
