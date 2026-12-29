<script lang="ts">
	import { pageList } from './pageList';

	let {
		page = $bindable(),
		count,
		phone = false,
		label = 'Pages'
	}: {
		/** counted from 0 */
		page: number;
		count: number;
		/** fewer numbers, so 44px buttons fit on one line */
		phone?: boolean;
		label?: string;
	} = $props();

	const box =
		'grid size-8 place-items-center rounded-sm border transition-colors duration-150 max-[780px]:size-11';
	const idle = 'border-border-strong hover:border-copper hover:text-copper';
	const off =
		'disabled:border-border-disabled disabled:text-border-strong disabled:hover:border-border-disabled disabled:hover:text-border-strong';
</script>

{#if count > 1}
	<nav aria-label={label} class="flex items-center gap-1.5">
		<button
			type="button"
			onclick={() => (page = Math.max(0, page - 1))}
			disabled={page === 0}
			class="{box} {idle} {off}"
			aria-label="Previous page">←</button
		>
		{#each pageList(page, count, phone) as p, i (p ?? `gap ${i}`)}
			{#if p === null}
				<span class="w-4 text-center text-ink-faint" aria-hidden="true">…</span>
			{:else}
				<button
					type="button"
					onclick={() => (page = p)}
					aria-current={p === page ? 'page' : undefined}
					aria-label="Page {p + 1}"
					class="{box} {p === page ? 'border-copper bg-copper text-copper-text' : idle}"
				>
					{p + 1}
				</button>
			{/if}
		{/each}
		<button
			type="button"
			onclick={() => (page = Math.min(count - 1, page + 1))}
			disabled={page === count - 1}
			class="{box} {idle} {off}"
			aria-label="Next page">→</button
		>
	</nav>
{/if}
