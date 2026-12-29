<script lang="ts">
	import type { Badge } from './badges';

	let { badge, wrap = false }: { badge: Badge; wrap?: boolean } = $props();

	const look = $derived(
		{ public: 'bg-rough', us: 'bg-raised', former: 'border-dashed', closed: 'bg-border-disabled' }[
			badge.kind as string
		] ?? ''
	);
</script>

<span
	class="inline-block rounded-sm border border-border-strong px-1.5 py-0.5 font-mono text-[11px] leading-[14px] text-ink-muted {wrap
		? ''
		: 'whitespace-nowrap'} {look}"
	>{badge.text}{#if badge.rank}&nbsp;<b class="font-semibold text-ink">{badge.rank}</b
		>{/if}{#if badge.best}{' · '}Best {badge.best}{/if}</span
>
