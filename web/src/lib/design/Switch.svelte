<script lang="ts">
	let { label, checked = $bindable() }: { label: string; checked: boolean } = $props();
</script>

<button
	type="button"
	role="switch"
	aria-checked={checked}
	onclick={() => (checked = !checked)}
	class="inline-flex min-h-9 items-center gap-2.5 text-left text-[14px] max-[780px]:min-h-11"
>
	<span
		class="relative h-5 w-9 shrink-0 rounded-full border transition-colors duration-150 {checked
			? 'border-copper bg-copper'
			: 'border-border-strong bg-field'}"
	>
		<span
			class="absolute top-[3px] left-[3px] size-3 rounded-full transition-transform duration-150 {checked
				? 'translate-x-4 bg-raised'
				: 'bg-ink-faint'}"
		></span>
	</span>
	{label}
</button>
