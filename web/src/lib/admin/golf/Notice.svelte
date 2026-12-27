<script lang="ts">
	import type { Snippet } from 'svelte';
	let { children }: { children: Snippet } = $props();
</script>

<!-- something went wrong, or needs an answer -->
<div
	role="alert"
	class="flex items-start gap-2.5 rounded-sm border border-copper bg-copper-wash px-3.5 py-2.5 text-[14px] leading-5"
>
	<span aria-hidden="true" class="font-mono text-[13px] font-semibold text-copper">!</span>
	<div class="min-w-0 flex-1">{@render children()}</div>
</div>
