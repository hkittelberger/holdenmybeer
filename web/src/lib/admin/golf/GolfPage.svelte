<script lang="ts">
	import type { Snippet } from 'svelte';
	import Breadcrumbs from '$lib/components/Breadcrumbs.svelte';
	import Seo from '$lib/components/Seo.svelte';
	import { card, solid } from '$lib/admin/styles';
	import GolfNav from './GolfNav.svelte';

	let {
		title,
		note = '',
		crumb,
		current = '',
		add = false,
		bare = false,
		above,
		children
	}: {
		title: string;
		note?: string;
		/** this page in the trail; the course list is the trail's "Golf" */
		crumb?: { label: string; href: string };
		/** the active link in the golf menu */
		current?: string;
		/** show the "Add a course" button */
		add?: boolean;
		/** the page draws its own cards */
		bare?: boolean;
		/** over the title: the way back */
		above?: Snippet;
		children: Snippet;
	} = $props();
</script>

<Seo {title} description="Private golf tools." noindex />
<Breadcrumbs
	items={[
		{ label: 'Home', href: '/' },
		{ label: 'Admin', href: '/admin' },
		{ label: 'Golf', href: '/admin/golf' },
		...(crumb ? [crumb] : [])
	]}
/>

<div class="mx-auto max-w-[920px] px-[22px] py-10 max-[780px]:py-6">
	<!-- phones have no room for it above a long form -->
	<div class={current ? '' : 'max-[780px]:hidden'}><GolfNav {current} {add} /></div>
	<div
		class="flex items-start justify-between gap-3.5 {current
			? 'mt-[30px] max-[780px]:mt-6'
			: 'mt-[30px] max-[780px]:mt-0'}"
	>
		<div>
			{#if above}<div class="mb-2 text-[14px]">{@render above()}</div>{/if}
			<h1
				class="u-caps font-display text-[26px] leading-[30px] font-bold"
				style="font-variation-settings:'wdth' 116"
			>
				{title}
			</h1>
			{#if note}
				<p class="mt-1 font-mono text-[12px] tracking-[0.02em] text-ink-muted">{note}</p>
			{/if}
		</div>
		{#if add}
			<a
				href="/admin/golf/add"
				aria-label="Add a course"
				class="{solid} inline-flex items-center min-[780.02px]:hidden">Add</a
			>
		{/if}
	</div>
	{#if bare}
		{@render children()}
	{:else}
		<div class="{card} mt-4">{@render children()}</div>
	{/if}
</div>
