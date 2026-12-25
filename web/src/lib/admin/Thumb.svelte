<script lang="ts">
	let { src, size = 'size-10' }: { src: string | null; size?: string } = $props();
</script>

<span class="{size} shrink-0 overflow-hidden rounded-[2px] bg-sunken">
	{#if src}<img {src} alt="" loading="lazy" class="h-full w-full object-cover" />{/if}
</span>
