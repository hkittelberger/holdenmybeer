<script lang="ts" generics="Hit">
	import type { Snippet } from 'svelte';
	import Spinner from './Spinner.svelte';
	import { field, formLabel, label as smallLabel, solid } from './styles';

	let {
		label,
		placeholder,
		working,
		find,
		row,
		id,
		onpick,
		oninput,
		live = false,
		otherwise,
		query = $bindable('')
	}: {
		label: string;
		placeholder: string;
		/** shown while it waits: "Fetching catalogue…" */
		working: string;
		/** rejects with the message to show */
		find: (q: string) => Promise<Hit[]>;
		/** what one result shows, left of "Select" */
		row: Snippet<[Hit]>;
		id: (hit: Hit) => string;
		/** resolves once the pick is loaded; rejects to show why it wasn't */
		onpick: (hit: Hit) => Promise<void>;
		oninput?: () => void;
		/** search while typing, instead of on Enter or the button */
		live?: boolean;
		/** the way on when the right one isn't in the results; `close` puts them away */
		otherwise?: Snippet<[after: 'results' | 'nothing' | 'failed', close: () => void]>;
		query?: string;
	} = $props();

	let results = $state<Hit[]>([]);
	/** the search that came back empty */
	let nothing = $state('');
	let busy = $state(false);
	let failed = $state('');
	let debounce: ReturnType<typeof setTimeout>;

	function typed() {
		clearTimeout(debounce);
		oninput?.();
		nothing = '';
		if (query.trim().length < 2) results = [];
		else if (live) debounce = setTimeout(search, 300);
	}

	async function search() {
		const q = query.trim();
		if (q.length < 2) return;
		busy = true;
		failed = nothing = '';
		try {
			const found = await find(q);
			if (q !== query.trim()) return;
			results = found;
			if (!found.length && !live) nothing = q;
		} catch (e) {
			failed = (e as Error).message || 'Search failed.';
			results = [];
		} finally {
			busy = false;
		}
	}

	function close() {
		results = [];
		failed = nothing = '';
	}

	async function pick(hit: Hit) {
		busy = true;
		failed = '';
		try {
			await onpick(hit);
			results = [];
			if (live) query = '';
		} catch (e) {
			failed = (e as Error).message || 'Lookup failed.';
		} finally {
			busy = false;
		}
	}
</script>

<!-- not a <form>: this sits inside other forms -->
<div class="flex items-end gap-2.5">
	<label class="block min-w-0 flex-1">
		<span class={live ? smallLabel : formLabel}>{label}</span>
		<input
			type="search"
			bind:value={query}
			oninput={typed}
			onkeydown={(e) => {
				if (live || e.key !== 'Enter') return;
				e.preventDefault();
				if (!busy) search();
			}}
			{placeholder}
			class={field}
		/>
	</label>
	{#if !live}
		<button
			type="button"
			class="{solid} inline-flex min-h-[42px] items-center gap-2 {busy
				? 'cursor-progress bg-copper! text-copper-text! opacity-100!'
				: ''}"
			disabled={busy || query.trim().length < 2}
			onclick={search}
		>
			{#if busy}<Spinner />Searching{:else}Search{/if}
		</button>
	{/if}
</div>

{#if busy && live}
	<p class="u-caps mt-2 font-mono text-[10px] tracking-[0.1em] text-ink-faint">
		{working}
	</p>
{/if}
{#if failed}
	<div
		role="alert"
		class="mt-2 flex items-start gap-2 rounded-sm border border-copper bg-copper-wash px-3 py-2"
	>
		<span class="font-mono text-[12px] text-copper">!</span>
		<p class="text-[13px] text-ink-muted">{failed}</p>
	</div>
	{#if otherwise}<div class="mt-3">{@render otherwise('failed', close)}</div>{/if}
{/if}

{#if nothing}
	<div
		class="mt-3.5 rounded-sm border border-dashed border-border-strong px-4 py-4 text-[15px] text-ink"
	>
		<p role="status">Nothing found for “{nothing}”.</p>
		{#if otherwise}<div class="mt-3">{@render otherwise('nothing', close)}</div>{/if}
	</div>
{/if}

{#if results.length}
	<div class="mt-2.5 overflow-hidden rounded-sm border border-border-disabled">
		{#each results as r (id(r))}
			<button
				type="button"
				disabled={busy}
				onclick={() => pick(r)}
				class="flex w-full items-center gap-3 border-b border-rule bg-field px-3 py-2.5 text-left transition-colors duration-150 last:border-0 hover:bg-rowhover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-copper"
			>
				{@render row(r)}
				<span class="u-caps font-mono text-[10px] tracking-[0.08em] text-copper">Select</span>
			</button>
		{/each}
	</div>
	{#if otherwise}<div class="mt-3">{@render otherwise('results', close)}</div>{/if}
{/if}
