<script lang="ts">
	import type { Badge } from './badges';

	let { badge }: { badge: Badge } = $props();

	const look = $derived(
		{ public: 'bg-rough', us: 'bg-raised', former: 'border-dashed', closed: 'bg-border-disabled' }[
			badge.kind as string
		] ?? ''
	);
</script>

<span
	class="inline-block rounded-sm border border-border-strong px-1.5 py-0.5 font-mono text-[11px] leading-[14px] whitespace-nowrap text-ink-muted {look}"
	>{badge.text}{#if badge.rank}&nbsp;<b class="font-semibold text-ink">{badge.rank}</b>{/if}</span
>
