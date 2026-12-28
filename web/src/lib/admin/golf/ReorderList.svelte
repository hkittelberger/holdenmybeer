<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import { outline } from '$lib/admin/styles';

	let {
		places = $bindable(),
		name,
		full,
		empty,
		below
	}: {
		/** a course for each place, null for an empty one */
		places: (number | null)[];
		name: (id: number) => string;
		full: Snippet<[number]>;
		/** what an empty place offers */
		empty: Snippet<[place: number]>;
		/** under a row: the finder */
		below: Snippet<[place: number]>;
	} = $props();

	let list: HTMLOListElement;
	/** read out after a move */
	let news = $state('');

	/** Takes the row out and puts it back in at `to`; the ones between shift. */
	function move(from: number, to: number) {
		if (from === to) return;
		const next = [...places];
		next.splice(to, 0, ...next.splice(from, 1));
		places = next;
		const id = next[to];
		news = id ? `${name(id)} is now number ${to + 1}` : '';
	}

	async function step(place: number, by: -1 | 1) {
		move(place, place + by);
		await tick();
		// the pressed button stays under the finger or the focus
		const row = list.children[place + by];
		const [up, down] = row.querySelectorAll<HTMLButtonElement>('[data-step]');
		const [same, other] = by < 0 ? [up, down] : [down, up];
		(same.disabled ? other : same).focus();
	}

	// ── dragging ───────────────────────────────────────────────────────────
	// The rows keep their order until the drop, and only look moved. Moving
	// them in the page would end a touch.
	let drag = $state<{ from: number; to: number; y: number; dy: number; height: number }>();
	let middles: number[] = [];

	function grab(e: PointerEvent, from: number) {
		if (e.button || drag) return;
		e.preventDefault();
		const rows = [...list.children].map((r) => r.getBoundingClientRect());
		const top = window.scrollY;
		middles = rows.map((r) => r.top + top + r.height / 2);
		drag = { from, to: from, y: e.clientY + top, dy: 0, height: rows[from].height };
	}
	function pull(e: PointerEvent) {
		if (!drag) return;
		const dy = e.clientY + window.scrollY - drag.y;
		// past each row whose middle its edge has reached
		const at = middles[drag.from] + dy;
		const half = drag.height / 2;
		let to = drag.from;
		while (to < middles.length - 1 && at + half > middles[to + 1]) to++;
		while (to > 0 && at - half < middles[to - 1]) to--;
		drag = { ...drag, dy, to };
	}
	function drop() {
		if (!drag) return;
		const { from, to } = drag;
		drag = undefined;
		move(from, to);
	}
	const shift = (i: number): number => {
		if (!drag) return 0;
		if (i === drag.from) return drag.dy;
		if (i > drag.from && i <= drag.to) return -drag.height;
		if (i < drag.from && i >= drag.to) return drag.height;
		return 0;
	};
</script>

<svelte:window
	onpointermove={pull}
	onpointerup={drop}
	onpointercancel={() => (drag = undefined)}
	onkeydown={(e) => {
		if (e.key === 'Escape') drag = undefined;
	}}
/>

<ol bind:this={list} class={drag ? 'cursor-grabbing select-none' : ''}>
	{#each places as id, i (id ?? `empty-${i}`)}
		{@const held = drag?.from === i}
		<li
			class="relative border-b border-rule {held
				? 'z-10 bg-copper-wash shadow-[0_8px_24px_rgb(from_var(--color-shade)_r_g_b_/_.18)]'
				: drag
					? 'transition-transform duration-150 motion-reduce:transition-none'
					: ''}"
			style:transform={drag ? `translateY(${shift(i)}px)` : undefined}
		>
			<div class="flex min-h-[60px] items-center py-1.5 max-[780px]:min-h-[84px]">
				<span
					aria-hidden="true"
					class="flex h-11 w-9 shrink-0 cursor-grab touch-none items-center justify-center text-ink-muted hover:text-copper {drag
						? 'cursor-grabbing'
						: ''}"
					onpointerdown={(e) => grab(e, i)}
				>
					<svg width="12" height="18" viewBox="0 0 12 18" fill="currentColor">
						{#each [3, 9, 15] as y (y)}
							<circle cx="3" cy={y} r="1.5" /><circle cx="9" cy={y} r="1.5" />
						{/each}
					</svg>
				</span>
				<span
					class="w-11 shrink-0 pl-2.5 font-mono text-[15px] font-medium text-copper max-[780px]:w-9 max-[780px]:pl-0"
					>{(held ? drag!.to : i + (shift(i) ? Math.sign(shift(i)) : 0)) + 1}</span
				>
				{#if id !== null}
					<div
						class="flex min-w-0 flex-1 items-center gap-x-3 gap-y-1 max-[780px]:flex-col max-[780px]:items-stretch"
					>
						<div class="min-w-0 flex-1">{@render full(id)}</div>
						<div class="flex gap-1.5 max-[780px]:justify-end">
							{#snippet key(
								label: string,
								sign: string,
								press: () => void,
								off = false,
								arrow = true
							)}
								<button
									type="button"
									aria-label="{label}: {name(id)}"
									data-step={arrow ? '' : undefined}
									disabled={off}
									class="{outline} w-9 px-0! text-[13px]! max-[780px]:w-11"
									onclick={press}>{sign}</button
								>
							{/snippet}
							{@render key('Move up', '↑', () => step(i, -1), i === 0)}
							{@render key('Move down', '↓', () => step(i, 1), i === places.length - 1)}
							{@render key(
								'Remove',
								'×',
								() => {
									places = places.map((p) => (p === id ? null : p));
									news = `${name(id)} removed`;
								},
								false,
								false
							)}
						</div>
					</div>
				{:else}
					<span class="flex-1 text-[15px] text-ink-muted">Empty</span>
					{@render empty(i)}
				{/if}
			</div>
			{@render below(i)}
		</li>
	{/each}
</ol>
<p role="status" class="sr-only">{news}</p>
