<script lang="ts">
	let {
		options,
		value = $bindable(),
		label = ''
	}: { options: string[]; value: string; label?: string } = $props();
</script>

<div class="flex items-center gap-2">
	{#if label}
		<span class="u-caps font-mono text-[10px] tracking-[0.14em] text-ink-faint">{label}</span>
	{/if}
	<div
		class="inline-flex overflow-hidden rounded-sm border border-border-strong"
		role="group"
		aria-label={label || 'Toggle'}
	>
		{#each options as opt, i (opt)}
			<button
				type="button"
				onclick={() => (value = opt)}
				aria-pressed={value === opt}
				class="u-caps min-h-[32px] px-3 py-1 font-mono text-[11px] tracking-[0.06em] transition-colors duration-150 {i &&
				options.length > 2
					? 'border-l border-border-strong'
					: ''} {value === opt
					? 'bg-copper text-copper-text'
					: 'bg-field text-ink-muted hover:text-copper'}"
			>
				{opt}
			</button>
		{/each}
	</div>
</div>
