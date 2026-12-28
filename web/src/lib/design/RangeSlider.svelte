<script lang="ts">
	// Dual-thumb range. Drag either thumb, click the track to move the
	// nearest, arrow keys to step. Handoff §4 "RangeSlider".
	let {
		min,
		max,
		step = 1,
		lo = $bindable(min),
		hi = $bindable(max),
		format = (n: number) => String(n),
		label,
		roomy = false
	}: {
		min: number;
		max: number;
		step?: number;
		lo?: number;
		hi?: number;
		format?: (n: number) => string;
		label: string;
		/** lines the track up with a select beside it */
		roomy?: boolean;
	} = $props();

	let track = $state<HTMLDivElement>();
	let drag = $state<'lo' | 'hi' | 'either' | null>(null);
	let grabbed = 0; // how far from the handle's centre it was picked up

	const pct = (v: number) => ((v - min) / (max - min)) * 100;
	const clampStep = (v: number) => {
		const s = Math.round((v - min) / step) * step + min;
		return Math.max(min, Math.min(max, s));
	};

	function valueAt(clientX: number): number {
		if (!track) return min;
		const r = track.getBoundingClientRect();
		return clampStep(min + ((clientX - r.left) / r.width) * (max - min));
	}

	// The touch areas overlap when the handles are close, so take the nearer one.
	// When both sit on one value, the way the pointer moves decides.
	function pointerDown(e: PointerEvent) {
		if (!track) return;
		e.stopPropagation(); // picking a handle up is not a click on the track
		(e.target as HTMLElement).setPointerCapture(e.pointerId);
		const r = track.getBoundingClientRect();
		const from = (v: number) => e.clientX - (r.left + (pct(v) / 100) * r.width);
		drag = lo === hi ? 'either' : Math.abs(from(lo)) <= Math.abs(from(hi)) ? 'lo' : 'hi';
		grabbed = from(drag === 'hi' ? hi : lo);
	}
	function pointerMove(e: PointerEvent) {
		if (!drag) return;
		const v = valueAt(e.clientX - grabbed);
		if (drag === 'either') {
			if (v === lo) return;
			drag = v < lo ? 'lo' : 'hi';
		}
		if (drag === 'lo') lo = Math.min(v, hi);
		else hi = Math.max(v, lo);
	}
	function trackDown(e: PointerEvent) {
		const v = valueAt(e.clientX);
		if (Math.abs(v - lo) <= Math.abs(v - hi)) lo = Math.min(v, hi);
		else hi = Math.max(v, lo);
	}
	function key(which: 'lo' | 'hi', e: KeyboardEvent) {
		const d =
			e.key === 'ArrowLeft' || e.key === 'ArrowDown'
				? -step
				: e.key === 'ArrowRight' || e.key === 'ArrowUp'
					? step
					: e.key === 'Home'
						? -Infinity
						: e.key === 'End'
							? Infinity
							: 0;
		if (!d) return;
		e.preventDefault();
		if (which === 'lo') lo = Math.max(min, Math.min(clampStep(lo + d), hi));
		else hi = Math.min(max, Math.max(clampStep(hi + d), lo));
	}
</script>

<svelte:window
	onpointermove={pointerMove}
	onpointerup={() => (drag = null)}
	onpointercancel={() => (drag = null)}
/>

<div>
	<div class="flex items-baseline justify-between">
		<span class="u-caps font-mono text-[10px] tracking-[0.14em] text-ink-faint">{label}</span>
		<span class="font-mono text-[11px] text-ink-muted">
			{lo === hi ? format(lo) : `${format(lo)} – ${format(hi)}`}
		</span>
	</div>
	<div
		bind:this={track}
		onpointerdown={trackDown}
		role="presentation"
		class="relative {roomy ? 'mt-6' : 'mt-2'} h-1 cursor-pointer rounded-full bg-border-disabled"
	>
		<div
			class="absolute h-full rounded-full bg-copper"
			style="left:{pct(lo)}%;right:{100 - pct(hi)}%"
		></div>
		{#each [{ w: 'lo', v: lo } as const, { w: 'hi', v: hi } as const] as thumb (thumb.w)}
			<button
				type="button"
				aria-label={`${label} ${thumb.w === 'lo' ? 'minimum' : 'maximum'}`}
				aria-valuenow={thumb.v}
				aria-valuemin={min}
				aria-valuemax={max}
				role="slider"
				onpointerdown={pointerDown}
				onkeydown={(e) => key(thumb.w, e)}
				class="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 touch-pan-y rounded-full border border-copper-deep bg-field focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-copper max-[780px]:size-6 max-[780px]:before:absolute max-[780px]:before:-inset-[11px]"
				style="left:{pct(thumb.v)}%"
			></button>
		{/each}
	</div>
</div>
