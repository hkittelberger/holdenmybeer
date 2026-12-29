<!-- The box beside a pin or a state. One shell; what is in it depends on what was opened. -->
<script module lang="ts">
	import type { Box, Point as At } from './pins';

	/** A state's or country's shape in the flat world. */
	export interface Outline {
		box: Box;
		rings: At[][];
	}
</script>

<script lang="ts">
	import { badgesOf } from './badges';
	import { photoUrl, whenPlayed } from './course';
	import CourseBadge from './CourseBadge.svelte';
	import { wished, wishlistIn } from './filters';
	import type { Filters, Opened } from './filters.svelte';
	import { siteName, toWorld, type Point } from './pins';
	import { fromRegionKey, placeName, regionKey, regionName } from './places';
	import type { PublicCourse, PublicGolf } from './public';

	let {
		filters,
		opened,
		data,
		outlines,
		at,
		above,
		width,
		height,
		onclose
	}: {
		filters: Filters;
		opened: Opened;
		data: PublicGolf;
		/** by `regionKey` */
		outlines: Map<string, Outline>;
		/** what it points at */
		at: Point;
		/** always above it, even while the map is still moving there */
		above: boolean;
		/** the map's size */
		width: number;
		height: number;
		onclose: (e: MouseEvent) => void;
	} = $props();

	const phone = $derived(width < 780);

	// ── what is in it ──
	const course = $derived(
		'slug' in opened ? data.courses.find((c) => c.slug === opened.slug) : null
	);
	/** every course at that clubhouse */
	const here = $derived(
		course
			? data.courses
					.filter((c) => c.lat === course.lat && c.lng === course.lng)
					.sort((a, b) => a.name.localeCompare(b.name))
			: []
	);
	const place = $derived(opened.kind === 'unplayed' ? opened.place : '');
	/** the wishlist courses under one pin */
	const wishes = $derived(
		opened.kind === 'wishlist'
			? wished(data).filter((w) => w.lat === opened.lat && w.lng === opened.lng)
			: []
	);
	const wishlist = $derived(place ? wishlistIn(place, data) : wishes.length > 1 ? wishes : []);
	const shown = $derived(wishlist.slice(0, phone ? 3 : 4));
	const name = $derived(
		place
			? regionName(fromRegionKey(place))
			: wishes.length
				? wishes.length > 1
					? placeName(wishes[0])
					: wishes[0].name
				: opened.kind === 'site'
					? siteName(here)
					: (course?.name ?? '')
	);
	/** what is true for all of them */
	const shared = $derived(
		here.length
			? badgesOf(here[0], true).filter((b) =>
					here.every((c) => badgesOf(c, true).some((o) => o.text === b.text && o.rank === b.rank))
				)
			: []
	);
	/** "Bluffs" of "Arcadia Bluffs Golf Club (Bluffs)" */
	const short = (c: PublicCourse) => c.name.match(/ \(([^)]*)\)$/)?.[1] ?? c.name;

	// ── the picture: mine, then the view from above, then the outline ──
	let broken = $state<string[]>([]);
	const picture = $derived(
		[course?.photo, course?.aerial].find((key) => key && !broken.includes(key))
	);
	const BAND = { width: 76, height: 60 };
	const outline = $derived.by(() => {
		const shape = course && outlines.get(regionKey(course));
		if (!course || !shape) return null;
		const [west, north, east, south] = shape.box;
		const scale = Math.min((BAND.width - 6) / (east - west), (BAND.height - 6) / (south - north));
		const put = (p: Point) => ({
			x: (p.x - (west + east) / 2) * scale + BAND.width / 2,
			y: (p.y - (north + south) / 2) * scale + BAND.height / 2
		});
		return {
			d: shape.rings
				.map((ring) => {
					const points = ring.map(put).map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
					return `M${points.filter((p, i) => p !== points[i - 1]).join('L')}Z`;
				})
				.join(''),
			dot: put(toWorld(course.lng, course.lat))
		};
	});
	const played = $derived(
		course ? data.courses.filter((c) => regionKey(c) === regionKey(course)).length : 0
	);

	// ── where it goes ──
	const wide = $derived(phone ? 262 : 272);
	const gap = $derived(place ? 6 : wishes.length ? 11 : 19);
	const gone = $derived(
		!above && (at.x < -20 || at.x > width + 20 || at.y < -20 || at.y > height + 20)
	);
	// inside the map, and clear of the zoom buttons
	const left = $derived(Math.max(8, Math.min(width - wide - (phone ? 8 : 60), at.x - wide / 2)));
	const upright = $derived(
		above || at.y > height / 2
			? `bottom:${Math.max(8, height - at.y + gap)}px`
			: `top:${Math.max(8, at.y + gap)}px`
	);

	// The keyboard goes in with it, and stays in it when what it shows changes.
	let closer = $state<HTMLButtonElement>();
	$effect(() => {
		void opened;
		if (filters.byKeyboard) closer?.focus({ preventScroll: true });
	});

	const label = 'block u-caps font-mono text-[10px] leading-[13px] tracking-[0.1em] text-ink-faint';
	const heading = 'u-caps font-display text-[15px] leading-[18px] font-semibold tracking-[0.02em]';
</script>

{#snippet title(under: string)}
	<h3 class="{heading} text-ink" style="font-variation-settings:'wdth' 112">{name}</h3>
	<p class="mt-1 text-[13px] leading-[18px] text-ink-muted">{under}</p>
{/snippet}

{#if name && !gone}
	<div
		role="dialog"
		aria-label={name}
		class="absolute z-10 overflow-hidden rounded-[3px] border border-border bg-raised shadow-[0_14px_30px_rgb(from_var(--color-shade)_r_g_b_/_.2)]"
		style="left:{left}px;{upright};width:{wide}px"
	>
		<button
			bind:this={closer}
			type="button"
			aria-label="Close"
			onclick={onclose}
			class="group absolute top-[7px] right-[7px] z-[2] grid size-7 place-items-center focus-visible:-outline-offset-2 max-[780px]:top-0 max-[780px]:right-0 max-[780px]:size-11"
		>
			<span
				class="grid size-[26px] place-items-center rounded-sm border border-border bg-raised font-mono text-[16px] leading-none text-ink group-hover:border-copper group-hover:text-copper"
				>×</span
			>
		</button>

		{#if wishes.length === 1}
			<div class="py-3.5 pr-11 pl-3.5">
				{@render title(placeName(wishes[0]))}
				<p class="mt-1.5 font-mono text-[11px] leading-[15px] text-ink-muted">
					Not yet played · {wishes[0].rank ? `Public #${wishes[0].rank}` : 'My pick'}
				</p>
			</div>
		{:else if opened.kind === 'unplayed' || wishes.length}
			<div class="py-3.5 pr-11 pl-3.5">{@render title('Not yet played')}</div>
			<div class="border-t border-rule px-3.5 pt-[11px] pb-[13px]">
				{#if wishlist.length}
					<p class={label}>On my wishlist</p>
					<ul class="mt-1">
						{#each shown as w (w.name)}
							<li class="flex items-center gap-[9px] py-[3px] text-[14px] leading-[19px] text-ink">
								<span
									aria-hidden="true"
									class="size-[9px] shrink-0 rounded-full border-[1.5px] border-ink"
								></span>
								<span class="min-w-0 flex-1">{w.name}</span>
								<span class="font-mono text-[11px] text-ink-muted"
									>{w.rank ? `#${w.rank}` : 'My pick'}</span
								>
							</li>
						{/each}
					</ul>
					{#if wishlist.length > shown.length}
						<p class="mt-1.5 font-mono text-[11px] leading-[15px] text-ink-muted">
							and {wishlist.length - shown.length} more
						</p>
					{/if}
				{:else}
					<p class="text-[14px] leading-[19px] text-ink-muted">Nothing on the wishlist here.</p>
				{/if}
			</div>
		{:else if opened.kind === 'site'}
			<div class="py-3 pr-11 pl-3.5">
				{@render title(`${placeName(here[0])} · ${here.length} courses`)}
			</div>
			<ul>
				{#each here as c (c.slug)}
					<li class="border-t border-rule">
						<button
							type="button"
							onclick={(e) => filters.open({ kind: 'course', slug: c.slug }, e)}
							class="flex min-h-11 w-full items-center justify-between gap-3 px-3.5 py-1.5 text-left hover:bg-rowhover focus-visible:-outline-offset-2"
						>
							<span class="text-[15px] leading-5 text-ink">{short(c)}</span>
							<span class="font-mono text-[12px] leading-4 whitespace-nowrap text-ink-muted"
								>{whenPlayed(c)} <span aria-hidden="true">→</span></span
							>
						</button>
					</li>
				{/each}
			</ul>
			{#if shared.length}
				<div class="flex flex-wrap gap-[5px] border-t border-rule px-3.5 pt-2.5 pb-3">
					{#each shared as b (b.text)}<CourseBadge badge={b} wrap />{/each}
				</div>
			{/if}
		{:else if course}
			{#if picture}
				<!-- its space is there before it is -->
				<div class="relative h-[120px] border-b border-border bg-rough">
					{#key picture}
						<img
							src={photoUrl(picture)}
							alt={picture === course.photo ? `My photo of ${name}` : `${name} from above`}
							decoding="async"
							class="size-full object-cover"
							onerror={() => broken.push(picture)}
						/>
					{/key}
					{#if picture === course.aerial}
						<span
							class="absolute bottom-0 left-0 rounded-tr-sm bg-raised/85 px-1.5 font-mono text-[10px] leading-4 text-ink-muted"
							>Aerial: USGS</span
						>
					{/if}
				</div>
			{:else}
				<div
					class="flex h-[76px] items-center gap-3.5 border-b border-border bg-rough py-2 pr-11 pl-3.5"
				>
					{#if outline}
						<svg {...BAND} viewBox="0 0 {BAND.width} {BAND.height}" aria-hidden="true">
							<path d={outline.d} class="fill-fairway stroke-mark" stroke-width=".9" />
							<circle
								cx={outline.dot.x}
								cy={outline.dot.y}
								r="3.6"
								class="fill-copper stroke-raised"
								stroke-width="1.5"
							/>
						</svg>
					{/if}
					<p>
						<span
							class="u-caps block font-display text-[13px] leading-4 font-semibold tracking-[0.02em] text-ink"
							style="font-variation-settings:'wdth' 112">{regionName(course)}</span
						>
						<span class="mt-[3px] block font-mono text-[11px] leading-[14px] text-ink-muted"
							>{played} {played === 1 ? 'course' : 'courses'} played</span
						>
					</p>
				</div>
			{/if}
			<div class="grid gap-2.5 px-3.5 pt-3 pb-3.5">
				<div>
					{@render title(placeName(course))}
					{#if course.formerNames.length}
						<p class="text-[13px] leading-[18px] text-ink-muted">
							Formerly {course.formerNames.join(', ')}
						</p>
					{/if}
				</div>
				<dl class="grid grid-cols-[1.2fr_1fr] gap-2.5 text-[13px] leading-[18px] text-ink">
					{#if course.architects.length}
						<div>
							<dt class={label}>{course.architects.length > 1 ? 'Architects' : 'Architect'}</dt>
							<dd class="mt-0.5">{course.architects.join(', ')}</dd>
						</div>
					{/if}
					<div>
						<dt class={label}>First played</dt>
						<dd class="mt-0.5">{whenPlayed(course)}</dd>
					</div>
				</dl>
				{#if badgesOf(course).length}
					<div class="flex flex-wrap gap-[5px]">
						{#each badgesOf(course, true) as b (b.text)}<CourseBadge badge={b} wrap />{/each}
					</div>
				{/if}
				{#if here.length > 1}
					<button
						type="button"
						onclick={(e) => filters.open({ kind: 'site', slug: here[0].slug }, e)}
						class="min-h-6 justify-self-start font-mono text-[12px] leading-4 text-copper underline underline-offset-[3px] hover:text-ink max-[780px]:min-h-11"
						>{here.length === 2 ? 'Both' : `All ${here.length}`} courses here</button
					>
				{/if}
			</div>
		{/if}
	</div>
{/if}
