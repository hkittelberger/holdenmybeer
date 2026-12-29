<!-- Search, suggestions, the filter panel and the chips. Used twice on the page, with one state. -->
<script lang="ts">
	import { tick } from 'svelte';
	import RangeSlider from '$lib/design/RangeSlider.svelte';
	import { BADGES, type BadgeKind } from './badges';
	import { chipsOf } from './filters';
	import type { Filters } from './filters.svelte';
	import { STATES, placeName, regionKey, regionName } from './places';
	import { byArchitect, countBy, type PublicCourse } from './public';

	let {
		filters,
		courses,
		matches,
		thisYear,
		onpick
	}: {
		filters: Filters;
		courses: PublicCourse[];
		/** the ones that fit, best first */
		matches: PublicCourse[];
		thisYear: number;
		/** a suggestion was chosen */
		onpick: (course: PublicCourse, e: MouseEvent, from: () => HTMLElement | null) => void;
	} = $props();

	const id = $props.id();
	let open = $state(false);
	let typing = $state(false);
	let box = $state<HTMLElement>();
	let input = $state<HTMLInputElement>();
	let filterButton = $state<HTMLButtonElement>();

	/** The focus returns here when the popup closes, without opening the suggestions again. */
	let quiet = false;
	function comeBack() {
		quiet = document.activeElement !== input;
		return input ?? null;
	}

	const v = $derived(filters.values);
	const chips = $derived(chipsOf(v));
	const suggested = $derived(typing && v.q.trim() ? matches.slice(0, 5) : []);

	const places = $derived(countBy(courses));
	const unplayed = $derived.by(() => {
		const played = new Set(places.map(regionKey));
		return Object.entries(STATES).filter(([code]) => !played.has(`US-${code}`));
	});
	const architects = $derived(byArchitect(courses).sort((a, b) => a.name.localeCompare(b.name)));

	const first = $derived(Math.min(thisYear, ...courses.map((c) => c.year)));
	const last = $derived(Math.max(thisYear, ...courses.map((c) => c.year)));
	const setYears = (from: number, to: number) =>
		filters.set(from === first && to === last ? { from: null, to: null } : { from, to });

	// The button is gone after a click, so the keyboard needs somewhere to go on from.
	async function remove(change: () => void) {
		change();
		await tick();
		filterButton?.focus({ preventScroll: true });
	}

	function keys(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			typing = false;
			return;
		}
		if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
		const stops = [...(box?.querySelectorAll<HTMLElement>('input, li button') ?? [])];
		const next = stops[stops.indexOf(e.target as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)];
		if (!next) return;
		e.preventDefault();
		next.focus();
	}

	const label =
		'block u-caps font-mono text-[10px] leading-[14px] tracking-[0.14em] text-ink-faint';
	const control =
		'field w-full rounded-sm border border-border-strong bg-field text-ink h-10 px-2.5 text-[14px] max-[780px]:h-11 max-[780px]:text-[16px]';
	const small =
		'min-h-[30px] rounded-sm border px-2.5 font-mono text-[12px] leading-4 transition-colors duration-150 max-[780px]:min-h-11';
</script>

<div class="flex items-end gap-4 max-[780px]:gap-2.5">
	<div
		bind:this={box}
		class="relative min-w-0 flex-1"
		role="presentation"
		onkeydown={keys}
		onfocusout={(e) => {
			if (!box?.contains(e.relatedTarget as Node)) typing = false;
		}}
	>
		<label class={label} for="{id}-search">Search</label>
		<input
			bind:this={input}
			id="{id}-search"
			type="text"
			enterkeyhint="search"
			autocomplete="off"
			placeholder="course, city, state or architect"
			value={v.q}
			oninput={(e) => {
				filters.set({ q: e.currentTarget.value });
				typing = true;
			}}
			onfocus={() => {
				typing = !quiet;
				quiet = false;
			}}
			onkeydown={(e) => {
				if (e.key === 'Enter') typing = false;
			}}
			class="field mt-1.5 block h-[42px] w-full rounded-sm border border-border-strong bg-field px-3 text-[14px] text-ellipsis text-ink placeholder:text-ink-faint max-[780px]:h-11 max-[780px]:text-[16px]"
		/>
		{#if typing && v.q.trim()}
			<ul
				aria-label="Matching courses"
				class="absolute inset-x-0 top-full z-30 overflow-hidden rounded-[3px] border border-border bg-raised shadow-[0_14px_30px_rgb(from_var(--color-shade)_r_g_b_/_.2)] max-[780px]:-right-[104px]"
			>
				{#each suggested as c (c.slug)}
					<li>
						<button
							type="button"
							onclick={(e) => {
								typing = false;
								onpick(c, e, comeBack);
							}}
							class="flex min-h-11 w-full items-center justify-between gap-4 px-3 py-1.5 text-left hover:bg-rowhover focus-visible:-outline-offset-2 max-[780px]:flex-col max-[780px]:items-start max-[780px]:gap-0.5"
						>
							<span class="text-[15px] leading-5 text-ink">{c.name}</span>
							<span class="font-mono text-[12px] leading-4 text-ink-muted">{placeName(c)}</span>
						</button>
					</li>
				{/each}
				<li
					class="border-t border-rule px-3 py-2 font-mono text-[11px] leading-[15px] text-ink-muted"
				>
					{matches.length}
					{matches.length === 1 ? 'course matches' : 'courses match'}, on the map and in the list
				</li>
			</ul>
		{/if}
	</div>
	<div>
		<span aria-hidden="true" class="{label} block max-[780px]:hidden">Refine</span>
		<button
			bind:this={filterButton}
			type="button"
			onclick={() => (open = !open)}
			aria-expanded={open}
			aria-controls="{id}-panel"
			class="u-caps mt-1.5 block h-[42px] rounded-sm border px-3 font-mono text-[11px] tracking-[0.1em] whitespace-nowrap transition-colors duration-150 max-[780px]:h-11 {open ||
			chips.length > (v.q.trim() ? 1 : 0)
				? 'border-copper bg-copper text-copper-text'
				: 'border-border-strong bg-raised text-ink-muted hover:border-copper hover:text-copper'}"
		>
			Filters <span aria-hidden="true">▾</span>
		</button>
	</div>
</div>

<div id="{id}-panel" hidden={!open}>
	{#if open}
		<div
			class="mat mt-4 grid items-start gap-7 rounded-[3px] border border-border bg-sunken p-5 max-[780px]:gap-6 max-[780px]:p-4 min-[780px]:grid-cols-2 min-[1180px]:grid-cols-[1fr_1fr_1.25fr_1.7fr]"
		>
			<label class="flex min-w-0 flex-col gap-1.5">
				<span class={label}>State</span>
				<select
					class={control}
					value={v.place}
					onchange={(e) => filters.set({ place: e.currentTarget.value })}
				>
					<option value="">Any state</option>
					<optgroup label="Played">
						{#each places as p (regionKey(p))}
							<option value={regionKey(p)}>{regionName(p)} ({p.count})</option>
						{/each}
					</optgroup>
					<optgroup label="Not yet played">
						{#each unplayed as [code, name] (code)}
							<option value="US-{code}">{name}</option>
						{/each}
					</optgroup>
				</select>
			</label>
			<label class="flex min-w-0 flex-col gap-1.5">
				<span class={label}>Architect</span>
				<select
					class={control}
					value={v.architect}
					onchange={(e) => filters.set({ architect: e.currentTarget.value })}
				>
					<option value="">Any architect</option>
					{#each architects as a (a.name)}
						<option value={a.name}>{a.name} ({a.count})</option>
					{/each}
				</select>
			</label>
			<div class="pb-3">
				<RangeSlider
					label="First played"
					roomy
					min={first}
					max={last}
					bind:lo={
						() => Math.min(Math.max(v.from ?? first, first), last),
						(n) => setYears(n, Math.max(n, v.to ?? last))
					}
					bind:hi={
						() => Math.max(Math.min(v.to ?? last, last), first),
						(n) => setYears(Math.min(n, v.from ?? first), n)
					}
				/>
			</div>
			<div role="group" aria-labelledby="{id}-badge">
				<span id="{id}-badge" class={label}>Badge</span>
				<div class="mt-1.5 flex flex-wrap gap-1.5 max-[780px]:gap-2">
					{#each Object.entries(BADGES) as [kind, text] (kind)}
						<button
							type="button"
							aria-pressed={v.badge === kind}
							onclick={() => filters.set({ badge: v.badge === kind ? '' : (kind as BadgeKind) })}
							class="{small} {v.badge === kind
								? 'border-copper bg-copper text-copper-text'
								: 'border-border-strong bg-raised text-ink-muted hover:border-copper hover:text-copper'}"
							>{text}</button
						>
					{/each}
				</div>
			</div>
		</div>
	{/if}
</div>

{#if chips.length}
	<div class="mt-3.5 flex flex-wrap items-center gap-2">
		{#each chips as chip (chip.text)}
			<button
				type="button"
				aria-label="Remove {chip.text}"
				onclick={() => remove(() => filters.set(chip.without))}
				class="{small} flex items-center border-copper bg-copper pr-0 text-left text-copper-text"
				>{chip.text}<span aria-hidden="true" class="w-7 text-center text-[15px]">×</span></button
			>
		{/each}
		<button
			type="button"
			onclick={() => remove(() => filters.clear())}
			class="min-h-[30px] px-1.5 font-mono text-[12px] text-copper underline underline-offset-[3px] hover:text-ink max-[780px]:min-h-11"
			>Clear all</button
		>
	</div>
{/if}
