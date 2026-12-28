<script lang="ts">
	import Monogram from './Monogram.svelte';
	import Sleeve from './Sleeve.svelte';
	import { fmt } from './tokens';

	export interface RankItem {
		key: string;
		primary: string;
		secondary?: string | null;
		image_url?: string | null;
		cover_url?: string | null;
		accent_1?: string | null;
		accent_2?: string | null;
		/** the outline for `visual="state"` */
		shape?: { viewBox: string; d: string } | null;
		value: number;
	}

	let {
		title,
		items,
		visual = 'cover',
		selected = null,
		note = '',
		noun = 'items',
		showBar = false,
		compact = false,
		valueSuffix = '',
		emptyNote = 'Nothing here yet.',
		onselect,
		headerExtra
	}: {
		title: string;
		items: RankItem[];
		/** `initials`: a monogram in the page's ink */
		visual?: 'monogram' | 'initials' | 'cover' | 'state';
		/** the chosen row's key */
		selected?: string | null;
		/** replaces the count in the header */
		note?: string;
		/** what the header counts: "26 states" */
		noun?: string;
		showBar?: boolean;
		/** for small numbers: gives their room to the names and bars */
		compact?: boolean;
		valueSuffix?: string | ((value: number) => string);
		emptyNote?: string;
		onselect?: (item: RankItem) => void;
		headerExtra?: import('svelte').Snippet;
	} = $props();

	const max = $derived(Math.max(1, ...items.map((i) => i.value)));
</script>

{#snippet bar(value: number, place: string)}
	<span class="h-[7px] overflow-hidden rounded-full bg-border-disabled {place}">
		<span
			class="block h-full rounded-full bg-copper"
			style="width:{Math.max(4, (value / max) * 100)}%"
		></span>
	</span>
{/snippet}

{#snippet rowInner(it: RankItem, i: number)}
	<span class="font-mono text-[12px] text-ink-faintest">{String(i + 1).padStart(2, '0')}</span>
	<span class="flex justify-center">
		{#if visual === 'monogram' || visual === 'initials'}
			<Monogram name={it.primary} src={it.image_url} size={38} plain={visual === 'initials'} />
		{:else if visual === 'state'}
			{#if it.shape}
				<svg viewBox={it.shape.viewBox} class="size-10" aria-hidden="true">
					<path
						d={it.shape.d}
						class="fill-fairway stroke-mark"
						stroke-width="1"
						vector-effect="non-scaling-stroke"
					/>
				</svg>
			{/if}
		{:else}
			<span
				class="h-10 w-10 overflow-hidden rounded-[2px] shadow-[0_2px_8px_rgb(from_var(--color-shade)_r_g_b_/_.14)]"
			>
				{#if it.cover_url}
					<img
						src={it.cover_url}
						alt="{it.primary} — cover art"
						class="h-full w-full object-cover"
						loading="lazy"
					/>
				{:else}
					<Sleeve
						album={{ id: it.key, accent_1: it.accent_1 ?? null, accent_2: it.accent_2 ?? null }}
					/>
				{/if}
			</span>
		{/if}
	</span>
	<span class="min-w-0">
		<span class="block truncate text-[15px] text-ink">{it.primary}</span>
		{#if it.secondary}
			<span class="block truncate font-mono text-[12px] text-ink-faint">{it.secondary}</span>
		{/if}
		<!-- under the name when the board is narrow, beside it when there is room -->
		{#if showBar}{@render bar(it.value, 'mt-1.5 block @md:hidden')}{/if}
	</span>
	<span class="flex items-center gap-3">
		{#if showBar}
			{@render bar(it.value, `hidden w-24 @md:block ${compact ? '@lg:w-44' : ''}`)}
		{/if}
		<span
			class="flex {compact
				? 'w-12'
				: 'w-[5.25rem]'} flex-col items-end leading-none whitespace-nowrap"
		>
			<span class="font-mono text-[20px] font-medium text-ink">{fmt(it.value)}</span>
			{#if valueSuffix}
				<span class="u-caps mt-1 font-mono text-[9px] tracking-[0.1em] text-ink-faintest"
					>{typeof valueSuffix === 'string' ? valueSuffix : valueSuffix(it.value)}</span
				>
			{/if}
		</span>
	</span>
{/snippet}

<div
	class="mat @container flex h-full flex-col overflow-hidden rounded-[3px] border border-border bg-raised"
>
	<div
		class="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule px-5 pt-4 pb-3"
	>
		<h3 class="u-caps font-display text-[15px] font-bold tracking-[0.06em] text-ink">{title}</h3>
		<div class="flex items-baseline gap-3">
			{#if headerExtra}{@render headerExtra()}{/if}
			{#if items.length}
				<span class="u-caps font-mono text-[10px] tracking-[0.1em] text-ink-faintest">
					{note || `${items.length} ${noun} · scroll`}
				</span>
			{/if}
		</div>
	</div>

	{#if items.length === 0}
		<p class="px-5 py-10 text-center text-[13px] text-ink-muted">{emptyNote}</p>
	{:else}
		<div class="noscroll relative max-h-[460px] flex-1 overflow-y-auto">
			<ul>
				{#each items as it, i (it.key)}
					<li>
						{#if onselect}
							<button
								onclick={() => onselect(it)}
								aria-pressed={selected === null ? undefined : selected === it.key}
								class="{selected === it.key
									? 'bg-rowactive'
									: 'hover:bg-rowhover'} grid w-full grid-cols-[1.75rem_2.75rem_1fr_auto] items-center {compact
									? 'gap-2.5 @md:gap-3.5'
									: 'gap-3.5'} px-5 py-3.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-copper"
							>
								{@render rowInner(it, i)}
							</button>
						{:else}
							<div
								class="grid w-full grid-cols-[1.75rem_2.75rem_1fr_auto] items-center {compact
									? 'gap-2.5 @md:gap-3.5'
									: 'gap-3.5'} px-5 py-3.5"
							>
								{@render rowInner(it, i)}
							</div>
						{/if}
					</li>
				{/each}
			</ul>
			<div
				class="pointer-events-none sticky bottom-0 h-6 bg-gradient-to-t from-raised to-transparent"
			></div>
		</div>
	{/if}
</div>
