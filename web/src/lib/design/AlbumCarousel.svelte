<script lang="ts">
	import { packageArtist, packageName } from './package';
	import Sleeve from './Sleeve.svelte';
	import StackedSleeve from './StackedSleeve.svelte';
	import { rate, hmmss, noOrphan } from './tokens';
	import type { CatalogueAlbum } from '../../routes/music/+page.server';

	let {
		albums,
		hero = $bindable(0),
		onopen
	}: { albums: CatalogueAlbum[]; hero?: number; onopen: (id: string) => void } = $props();

	const n = $derived(albums.length);
	const heroAlbum = $derived(albums[hero]);

	function move(d: number) {
		hero = (hero + d + n) % n;
	}

	// Horizontal drag on the band. We DON'T capture the pointer (that would
	// swallow the child buttons' click events on desktop); we just watch the
	// delta and, if it's a real drag, step the wheel and suppress the click.
	let downX = 0;
	let dragged = false;
	function pointerDown(e: PointerEvent) {
		downX = e.clientX;
		dragged = false;
	}
	function pointerMove(e: PointerEvent) {
		if (e.buttons !== 1) return;
		if (Math.abs(e.clientX - downX) > 8) dragged = true;
	}
	function pointerUp(e: PointerEvent) {
		if (!dragged) return;
		const dx = e.clientX - downX;
		if (Math.abs(dx) > 40) move(dx < 0 ? 1 : -1);
	}

	// offset in [-2..2] relative to hero, wrapping
	function rel(i: number): number {
		let d = i - hero;
		if (d > n / 2) d -= n;
		if (d < -n / 2) d += n;
		return d;
	}
	// dx / rot are per-level *magnitudes*; the sign comes from the offset.
	// dx is a fraction (×100) of the hero sleeve's own width (--hw). Tuned so
	// each sleeve clears the previous one — paper shows between them.
	const DX = [0, 90, 158, 196];
	const ROT = [0, 7, 15, 19];
	const layout = (d: number) => {
		const a = Math.min(3, Math.abs(d));
		const sign = Math.sign(d);
		if (a === 0) return { dx: 0, s: 1, r: 0, f: 'none', z: 30, o: 1 };
		if (a === 1)
			return {
				dx: sign * DX[1],
				s: 0.72,
				r: sign * ROT[1],
				f: 'saturate(.72) brightness(.84)',
				z: 20,
				o: 1
			};
		if (a === 2)
			return { dx: sign * DX[2], s: 0.52, r: sign * ROT[2], f: 'brightness(.66)', z: 10, o: 1 };
		return { dx: sign * DX[3], s: 0.42, r: sign * ROT[3], f: 'brightness(.5)', z: 0, o: 0 };
	};

	function clickSleeve(d: number, id: string, i: number) {
		if (dragged) return;
		if (d === 0) onopen(id);
		else move(d > 0 ? 1 : -1);
	}

	const yearOf = (a: CatalogueAlbum) => (a.release_date ? a.release_date.slice(0, 4) : '');
</script>

<div class="select-none">
	<div
		class="relative mx-auto"
		style="--hw:clamp(160px, 26vw, 312px); height:calc(var(--hw) + 12px); max-width:min(1040px, 98vw)"
		onpointerdown={pointerDown}
		onpointermove={pointerMove}
		onpointerup={pointerUp}
		role="group"
		aria-roledescription="carousel"
	>
		{#each albums as a, i (a.id)}
			{@const d = rel(i)}
			{@const L = layout(d)}
			{@const shadow =
				d === 0
					? '0 26px 52px rgb(from var(--color-shade) r g b / .34)'
					: '0 12px 30px rgb(from var(--color-shade) r g b / .3)'}
			<button
				class="absolute top-1/2 left-1/2 cursor-pointer transition-transform duration-[420ms] focus-visible:outline-[3px] focus-visible:outline-offset-[5px] focus-visible:outline-copper"
				style="
					width: var(--hw);
					transform: translate(-50%,-50%) translateX(calc({L.dx /
					100} * var(--hw))) scale({L.s}) rotate({L.r}deg);
					filter:{L.f}; z-index:{L.z}; opacity:{L.o};
					transition-timing-function: cubic-bezier(.22,.7,.2,1);
					pointer-events:{L.o === 0 ? 'none' : 'auto'};
				"
				aria-hidden={L.o === 0}
				aria-label={d === 0 ? `Open ${packageName(a)}` : `Show ${packageName(a)}`}
				onclick={() => clickSleeve(d, a.id, i)}
			>
				<div class="relative" style={a.behind ? '' : `box-shadow:${shadow}`}>
					{#if a.behind}
						<StackedSleeve album={a} behind={a.behind} year={yearOf(a)} {shadow} />
					{:else}
						<Sleeve
							album={a}
							cover={a.cover_url}
							alt="{a.name} by {a.artist} — album cover"
							year={yearOf(a)}
						/>
					{/if}
					{#if d === 0 && a.rating != null}
						<span
							class="absolute {a.behind
								? 'right-[16%]'
								: 'right-0'} -bottom-3 translate-x-3 bg-copper px-3 py-2 font-mono text-lg font-medium text-copper-text"
						>
							{rate(a.rating)}
						</span>
					{/if}
				</div>
			</button>
		{/each}
	</div>

	{#if heroAlbum}
		<!-- arrows are absolutely anchored to the top corners of this block (a
		     fixed distance below the carousel) so the title, which grows
		     downward, gets the full width and never has to break a word. -->
		<div class="relative mx-auto mt-7 max-w-[600px] px-10 text-center sm:px-14">
			<button
				aria-label="Previous record"
				onclick={() => move(-1)}
				class="absolute top-1 left-0 grid size-9 place-items-center rounded-full border border-ink-faint text-ink hover:border-copper hover:text-copper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-copper sm:size-11"
			>
				←
			</button>
			<p
				class="u-caps font-display text-[clamp(15px,3.7vw,30px)] leading-tight font-bold text-pretty [overflow-wrap:break-word] [hyphens:none] text-ink"
				style="font-variation-settings:'wdth' 115"
			>
				{noOrphan(packageName(heroAlbum))}
			</p>
			<p class="mt-0.5 truncate text-ink-muted">{packageArtist(heroAlbum)}</p>
			<p class="u-caps mt-1.5 font-mono text-[11px] tracking-[0.1em] text-ink-faint">
				{yearOf(heroAlbum)} · {hmmss(heroAlbum.package_length_ms)}{heroAlbum.rating != null
					? ` · Rated ${rate(heroAlbum.rating)}`
					: ''}
			</p>
			<button
				aria-label="Next record"
				onclick={() => move(1)}
				class="absolute top-1 right-0 grid size-9 place-items-center rounded-full border border-ink-faint text-ink hover:border-copper hover:text-copper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-copper sm:size-11"
			>
				→
			</button>
		</div>
		<div class="mt-3 flex justify-center gap-2">
			{#each albums as a, i (a.id)}
				<button
					aria-label={`Go to ${packageName(a)}`}
					onclick={() => (hero = i)}
					class="h-2 rounded-full transition-all {i === hero
						? 'w-6 bg-copper'
						: 'w-2 border border-ink-faintest'}"
				></button>
			{/each}
		</div>
	{/if}
</div>
