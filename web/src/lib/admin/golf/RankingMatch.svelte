<script lang="ts" module>
	/** Rank to course, for saving. */
	export type Matches = [number, number][];
</script>

<script lang="ts">
	import type { SubmitFunction } from '@sveltejs/kit';
	import { enhance } from '$app/forms';
	import { beforeNavigate } from '$app/navigation';
	import SaveButton from '$lib/admin/SaveButton.svelte';
	import { card, field, outline, solid } from '$lib/admin/styles';
	import { placeName } from '$lib/golf/places';
	import { matchList, type Mine, type Ranked } from '$lib/golf/rankings';
	import Notice from './Notice.svelte';

	let {
		ranked,
		mine,
		known,
		saved,
		action,
		payload,
		save,
		note = '',
		onsaved
	}: {
		ranked: Ranked[];
		mine: Mine[];
		/** what earlier editions were matched to */
		known: [string, number][];
		/** this edition's own matches, when it is opened again */
		saved?: Matches;
		action: string;
		/** the form's data */
		payload: (matches: Matches) => unknown;
		save: string;
		/** beside the save button */
		note?: string;
		onsaved: () => void | Promise<void>;
	} = $props();

	const course = $derived(new Map(mine.map((c) => [c.id, c])));

	// Which card a course is in is settled once, so answering doesn't move it.
	function sort() {
		const held = new Map(saved);
		const free = saved && new Set(held.values());
		const guesses = matchList(
			ranked.filter((r) => !held.has(r.rank)),
			mine.filter((c) => !free?.has(c.id)),
			new Map(known)
		);
		const ask: { r: Ranked; maybe: number[] }[] = [];
		const sure: Ranked[] = [];
		const rest: Ranked[] = [];
		const answers: Record<number, number | null | undefined> = {};
		for (const r of ranked) {
			const g = guesses.get(r.rank);
			const id = held.get(r.rank) ?? (saved ? null : g?.sure);
			const maybe = g ? (saved && g.sure !== null ? [g.sure] : g.maybe) : [];
			if (id) {
				sure.push(r);
				answers[r.rank] = id;
			} else if (maybe.length) {
				ask.push({ r, maybe });
				// opened again, it was saved as not mine
				answers[r.rank] = saved ? null : undefined;
			} else {
				rest.push(r);
				answers[r.rank] = null;
			}
		}
		return { ask, sure, rest, answers };
	}
	const { ask, sure, rest, answers: first } = sort();
	let answers = $state({ ...first });
	const suggested = { ...first };
	/** a match that was missed: pick it by hand */
	let picking = $state<Record<number, boolean>>({});

	const holder = $derived(
		new Map(Object.entries(answers).flatMap(([rank, id]) => (id ? [[id, Number(rank)]] : [])))
	);
	const waiting = $derived(ranked.filter((r) => answers[r.rank] === undefined).length);
	const matches = $derived<Matches>([...holder].map(([id, rank]) => [rank, id]));
	const tiles = $derived([
		['To check', waiting],
		['Matched', matches.length],
		['Not played', ranked.length - matches.length - waiting]
	]);

	// svelte-ignore state_referenced_locally
	let kept = $state(JSON.stringify(first));
	const changed = $derived(JSON.stringify(answers) !== kept);

	let busy = $state(false);
	let failed = $state('');
	let done = $state(false);
	const submit: SubmitFunction = ({ formData, cancel }) => {
		if (busy || waiting) return cancel();
		formData.set('data', JSON.stringify(payload($state.snapshot(matches) as Matches)));
		busy = true;
		done = false;
		failed = '';
		return async ({ result }) => {
			if (result.type === 'success') {
				kept = JSON.stringify(answers);
				await onsaved();
				done = true;
			} else
				failed =
					(result.type === 'failure' && result.data?.error) ||
					'Not saved. The connection dropped. Your matches are still here, so press Save to try again.';
			busy = false;
		};
	};

	let leaving = false;
	/** Leave without asking: the edition is gone. */
	export function discard() {
		leaving = true;
	}
	beforeNavigate((nav) => {
		if (leaving || (saved ? !changed : done)) return;
		if (nav.willUnload || !confirm('Leave without saving this list?')) nav.cancel();
	});

	const label = (r: Ranked) => `${r.name}, ${r.city ? `${r.city}, ` : ''}${r.region}`;
	const small =
		'u-caps block font-mono text-[11px] leading-[14px] tracking-[0.08em] text-ink-faint';
	const summary =
		'flex min-h-[52px] cursor-pointer list-none items-center gap-3 rounded-card px-5 text-[15px] hover:text-copper max-[780px]:px-4 [&::-webkit-details-marker]:hidden';
</script>

<dl class="mt-4 grid grid-cols-3 border-y border-t-ink border-b-border">
	{#each tiles as [name, n], i (name)}
		<div class="py-3 {i ? 'border-l border-border pl-[22px] max-[780px]:pl-3' : ''}">
			<dt class={small}>{name}</dt>
			<dd class="mt-1 font-mono text-[28px] leading-8 font-medium">{n}</dd>
		</div>
	{/each}
</dl>

{#if ask.length}
	<section class="{card} mt-4">
		<h2
			class="u-caps font-display text-[16px] font-bold"
			style="font-variation-settings:'wdth' 116"
		>
			Check these
		</h2>
		<ul>
			{#each ask as { r, maybe } (r.rank)}
				{@const answer = answers[r.rank]}
				{@const shown = answer ? [answer] : maybe}
				<li
					class="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-center gap-x-5 gap-y-2 border-b border-rule py-3.5 last:border-0 last:pb-0 max-[780px]:grid-cols-1"
				>
					<div>
						<span class={small}>On the list, #{r.rank}</span>
						<span class="block text-[15px] leading-[22px]">{label(r)}</span>
					</div>
					<div class="flex flex-col gap-2.5">
						{#each shown as id, i (id)}
							{@const c = course.get(id)!}
							{@const elsewhere = holder.has(id) && holder.get(id) !== r.rank}
							<div
								class="flex items-center justify-between gap-x-3 gap-y-2.5 max-[780px]:flex-col max-[780px]:items-start"
							>
								<div>
									<span class={small}>My course</span>
									<span class="block text-[15px] leading-[22px]">{c.name}, {placeName(c)}</span>
									{#if elsewhere}
										<span class="block text-[13px] text-ink-muted"
											>Matched to #{holder.get(id)}</span
										>
									{/if}
								</div>
								<div class="flex shrink-0 items-center gap-2">
									{#if answer === undefined}
										<button
											type="button"
											class={solid}
											disabled={elsewhere}
											onclick={() => (answers[r.rank] = id)}>Same course</button
										>
										{#if i === shown.length - 1}
											<button type="button" class={outline} onclick={() => (answers[r.rank] = null)}
												>Not mine</button
											>
										{/if}
									{:else if i === 0}
										<span
											role="status"
											class="font-mono text-[12px] {answer ? 'text-copper' : 'text-ink-muted'}"
											>{answer ? 'Matched ✓' : 'Not mine'}</span
										>
										<button
											type="button"
											class={outline}
											onclick={() => (answers[r.rank] = undefined)}>Undo</button
										>
									{/if}
								</div>
							</div>
						{/each}
					</div>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<details class="group mat mt-4 rounded-card border border-border bg-raised">
	<summary class={summary}>
		<span aria-hidden="true" class="text-[10px] text-copper group-open:rotate-90">▸</span>
		<span class="flex-1">{saved ? 'Matched' : 'Matched without help'}</span>
		<span class="font-mono text-[14px]">{sure.length}</span>
	</summary>
	<ul class="px-5 pb-3 max-[780px]:px-4">
		{#each sure as r (r.rank)}
			{@const c = course.get(suggested[r.rank]!)!}
			<li class="flex items-center gap-3 border-t border-rule py-2">
				<span class="w-8 shrink-0 font-mono text-[13px] text-ink-muted">{r.rank}</span>
				<span class="min-w-0 flex-1 {answers[r.rank] ? '' : 'opacity-60'}">
					<span class="block text-[15px] leading-5">{label(r)}</span>
					<span class="block text-[13px] leading-[19px] text-ink-muted"
						>{answers[r.rank] ? `${c.name}, ${placeName(c)}` : 'Not mine'}</span
					>
				</span>
				<button
					type="button"
					class="{outline} shrink-0"
					aria-label="{answers[r.rank] ? 'Not mine' : 'Undo'}: {r.name}"
					disabled={!answers[r.rank] && holder.has(c.id)}
					onclick={() => (answers[r.rank] = answers[r.rank] ? null : c.id)}
					>{answers[r.rank] ? 'Not mine' : 'Undo'}</button
				>
			</li>
		{/each}
	</ul>
</details>

<details class="group mat mt-4 rounded-card border border-border bg-raised">
	<summary class={summary}>
		<span aria-hidden="true" class="text-[10px] text-copper group-open:rotate-90">▸</span>
		<span class="flex-1">Not played yet</span>
		<span class="font-mono text-[14px]">{rest.length}</span>
	</summary>
	<ul class="px-5 pb-3 max-[780px]:px-4">
		{#each rest as r (r.rank)}
			{@const near = mine.filter((c) => c.country === 'US' && c.region === r.region)}
			<li
				class="flex items-center gap-x-3 border-t border-rule py-2 {picking[r.rank]
					? 'max-[780px]:flex-wrap max-[780px]:gap-y-1.5'
					: ''}"
			>
				<span class="w-8 shrink-0 font-mono text-[13px] text-ink-muted">{r.rank}</span>
				<span
					class="min-w-0 flex-1 text-[15px] leading-5 {picking[r.rank]
						? 'max-[780px]:basis-[80%]'
						: ''}">{label(r)}</span
				>
				{#if near.length && (picking[r.rank] || answers[r.rank])}
					<select
						aria-label="My course for {r.name}"
						class="{field} max-w-[280px] max-[780px]:ml-11 max-[780px]:max-w-none"
						{@attach (el) => el.focus()}
						value={answers[r.rank] ?? ''}
						onchange={(e) => (answers[r.rank] = Number(e.currentTarget.value) || null)}
					>
						<option value="">Not played</option>
						{#each near as c (c.id)}
							<option value={c.id} disabled={holder.has(c.id) && holder.get(c.id) !== r.rank}
								>{c.name}</option
							>
						{/each}
					</select>
				{:else if near.length}
					<button
						type="button"
						class="shrink-0 text-[13px] text-copper underline underline-offset-3 max-[780px]:min-h-11"
						aria-label="Played it? {r.name}"
						onclick={() => (picking[r.rank] = true)}>Played it?</button
					>
				{/if}
			</li>
		{/each}
	</ul>
</details>

<form method="POST" {action} use:enhance={submit} class="mt-7">
	{#if failed}<div class="mb-3.5"><Notice>{failed}</Notice></div>{/if}
	<div class="flex items-center gap-x-3.5 gap-y-2.5 max-[780px]:flex-col max-[780px]:items-stretch">
		<SaveButton label={save} {busy} disabled={!!waiting || (!!saved && !changed)} />
		<p class="text-[14px] leading-5 text-ink-muted" role="status">
			{#if waiting}{waiting} left to check before you can save.{:else if done && !changed}Saved ✓{/if}
			{note}
		</p>
	</div>
</form>
