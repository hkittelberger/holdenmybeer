<script lang="ts">
	let { items }: { items: { label: string; value: number; of?: number; note: string }[] } =
		$props();
</script>

<dl
	aria-label="Totals"
	class="mat grid border-t border-ink bg-paper max-[780px]:grid-cols-2 min-[780px]:auto-cols-fr min-[780px]:grid-flow-col min-[780px]:border-b min-[780px]:border-b-border"
>
	{#each items as t (t.label)}
		<div
			class="border-border py-3 max-[780px]:border-b max-[780px]:even:border-l max-[780px]:even:pl-3.5 min-[780px]:pb-3.5 min-[780px]:not-first:border-l min-[780px]:not-first:pl-6"
		>
			<dt class="u-caps font-mono text-[11px] leading-[14px] tracking-[0.14em] text-ink-faint">
				{t.label}
			</dt>
			<dd
				class="mt-1 font-mono text-[28px] leading-8 font-medium whitespace-nowrap text-ink min-[780px]:text-[34px] min-[780px]:leading-[38px]"
			>
				{t.value}{#if t.of}<span
						class="ml-[0.5em] text-[0.5em] leading-none font-normal text-ink-faint">of {t.of}</span
					>{/if}
			</dd>
			<dd class="mt-0.5 text-[13px] leading-[18px] text-ink-muted">{t.note}</dd>
		</div>
	{/each}
</dl>
