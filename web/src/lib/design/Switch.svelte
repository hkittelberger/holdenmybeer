<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		label,
		checked = $bindable(),
		small = false,
		children
	}: {
		label: string;
		checked: boolean;
		small?: boolean;
		/** after the label */
		children?: Snippet;
	} = $props();
</script>

<button
	type="button"
	role="switch"
	aria-checked={checked}
	onclick={() => (checked = !checked)}
	class="inline-flex items-center gap-2.5 text-left max-[780px]:min-h-11 {small
		? 'min-h-6 text-[11px]'
		: 'min-h-9 text-[14px]'}"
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
	{@render children?.()}
</button>
