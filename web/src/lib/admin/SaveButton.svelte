<script lang="ts">
	import Spinner from './Spinner.svelte';

	let {
		label,
		busy = false,
		disabled = false,
		large = false
	}: {
		label: string;
		/** this button's own save is on its way */
		busy?: boolean;
		disabled?: boolean;
		large?: boolean;
	} = $props();
</script>

<button
	disabled={disabled || busy}
	class="u-caps inline-flex min-h-9 items-center justify-center gap-2 rounded-sm font-mono focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-copper max-[780px]:min-h-11 {large
		? 'px-5 py-2.5 text-[11px] tracking-[0.14em]'
		: 'px-4 py-2 text-[10px] tracking-[0.12em]'} {busy
		? 'cursor-progress bg-copper text-copper-text'
		: 'bg-ink text-paper hover:bg-copper hover:text-copper-text disabled:opacity-40 disabled:hover:bg-ink disabled:hover:text-paper'}"
>
	{#if busy}<Spinner />{/if}
	{busy ? 'Saving…' : label}
</button>
