<!-- The box beside a pin or a state. One shell; what is in it depends on what was opened. -->
<script lang="ts">
	import { fromRegionKey, regionName } from './places';

	let {
		place,
		wishlist,
		at,
		width,
		height,
		onclose
	}: {
		/** the state, as a `regionKey` */
		place: string;
		wishlist: { name: string; rank: number | null }[];
		/** what it points at, and the size of the map */
		at: { x: number; y: number };
		width: number;
		height: number;
		onclose: () => void;
	} = $props();

	const phone = $derived(width < 780);
	const wide = $derived(phone ? 262 : 272);
	const name = $derived(regionName(fromRegionKey(place)));
	const shown = $derived(wishlist.slice(0, phone ? 3 : 4));
	const gone = $derived(at.x < -20 || at.x > width + 20 || at.y < -20 || at.y > height + 20);
	// inside the map, and clear of the zoom buttons
	const left = $derived(Math.max(8, Math.min(width - wide - (phone ? 8 : 60), at.x - wide / 2)));
	const GAP = 6;
	const upright = $derived(
		at.y > height / 2 ? `bottom:${height - at.y + GAP}px` : `top:${Math.max(8, at.y + GAP)}px`
	);
</script>

{#if !gone}
	<div
		role="dialog"
		aria-label={name}
		class="absolute z-10 overflow-hidden rounded-[3px] border border-border bg-raised shadow-[0_14px_30px_rgb(from_var(--color-shade)_r_g_b_/_.2)]"
		style="left:{left}px;{upright};width:{wide}px"
	>
		<button
			type="button"
			aria-label="Close"
			onclick={onclose}
			class="absolute top-2 right-2 grid size-7 place-items-center rounded-sm border border-border bg-raised font-mono text-[16px] leading-none text-ink hover:border-copper hover:text-copper max-[780px]:top-0 max-[780px]:right-0 max-[780px]:size-11"
			>×</button
		>
		<div class="border-b border-rule px-3.5 pt-3 pb-3.5">
			<h3
				class="u-caps pr-9 font-display text-[16px] leading-5 font-bold text-ink"
				style="font-variation-settings:'wdth' 112"
			>
				{name}
			</h3>
			<p class="mt-1 text-[14px] leading-[19px] text-ink-muted">Not yet played</p>
		</div>
		<div class="px-3.5 py-3">
			{#if wishlist.length}
				<p class="u-caps font-mono text-[10px] leading-[14px] tracking-[0.14em] text-ink-faint">
					On my wishlist
				</p>
				<ul class="mt-2 grid gap-1.5">
					{#each shown as w (w.name)}
						<li class="flex items-baseline gap-2.5 text-[14px] leading-[19px] text-ink">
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
					<p class="mt-2 font-mono text-[11px] leading-[15px] text-ink-muted">
						and {wishlist.length - shown.length} more
					</p>
				{/if}
			{:else}
				<p class="text-[14px] leading-[19px] text-ink-muted">Nothing on the wishlist here.</p>
			{/if}
		</div>
	</div>
{/if}
