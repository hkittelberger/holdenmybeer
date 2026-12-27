<script lang="ts">
	import { solid } from '$lib/admin/styles';

	let { current = '', add = false }: { current?: string; add?: boolean } = $props();

	// The ones without an address are still being built.
	const pages: { label: string; href?: string }[] = [
		{ label: 'Courses', href: '/admin/golf' },
		{ label: 'Top 10' },
		{ label: 'Milestones' },
		{ label: 'Wishlist' },
		{ label: 'Rankings', href: '/admin/golf/rankings' }
	];
	const box =
		'flex min-h-[34px] items-center justify-center border-l border-border-strong px-[15px] font-mono text-[12px] tracking-[0.03em] whitespace-nowrap first:border-l-0 max-[780px]:min-h-11 max-[780px]:flex-auto max-[780px]:px-1 max-[780px]:font-sans max-[780px]:text-[13px] max-[780px]:tracking-normal';
</script>

<nav aria-label="Golf" class="flex items-center justify-between gap-3">
	<div
		class="inline-flex overflow-hidden rounded-sm border border-border-strong bg-raised max-[780px]:w-full"
	>
		{#each pages as p (p.label)}
			{#if p.href}
				<a
					href={p.href}
					aria-current={p.label === current ? 'page' : undefined}
					class="{box} focus-visible:-outline-offset-2 {p.label === current
						? 'bg-copper text-copper-text'
						: 'text-ink-muted hover:text-copper'}">{p.label}</a
				>
			{:else}
				<span class="{box} text-ink-faintest opacity-60" title="Not built yet">{p.label}</span>
			{/if}
		{/each}
	</div>
	{#if add}
		<a href="/admin/golf/add" class="{solid} inline-flex items-center max-[780px]:hidden"
			>Add a course</a
		>
	{/if}
</nav>
