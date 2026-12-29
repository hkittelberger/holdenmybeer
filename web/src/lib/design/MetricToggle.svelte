<script lang="ts">
	let {
		options,
		value = $bindable(),
		label = '',
		name = label,
		tall = false
	}: {
		options: string[];
		value: string;
		label?: string;
		/** read out instead of the label, when that is shown elsewhere */
		name?: string;
		/** 36px, and 44px on phones: for forms */
		tall?: boolean;
	} = $props();
</script>

<div class="flex items-center gap-2">
	{#if label}
		<span class="u-caps font-mono text-[10px] tracking-[0.14em] text-ink-faint">{label}</span>
	{/if}
	<div
		class="inline-flex shrink-0 overflow-hidden rounded-sm border border-border-strong"
		role="group"
		aria-label={name || 'Toggle'}
	>
		{#each options as opt, i (opt)}
			<button
				type="button"
				onclick={() => (value = opt)}
				aria-pressed={value === opt}
				class="u-caps {tall
					? 'min-h-9 whitespace-nowrap max-[780px]:min-h-11'
					: 'min-h-[32px]'} px-3 py-1 font-mono text-[11px] tracking-[0.06em] transition-colors duration-150 {i &&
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
