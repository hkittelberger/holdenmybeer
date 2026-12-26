<script lang="ts">
	let { title, note = '' }: { title: string; note?: string } = $props();
</script>

<section class="rounded border border-dashed border-border-strong bg-card px-6 py-16 text-center">
	<p class="font-mono text-[11px] tracking-[0.18em] text-ink-faint uppercase">Work in progress</p>
	<h1 class="mt-3 text-2xl font-bold tracking-wide uppercase">{title}</h1>
	{#if note}<p class="mx-auto mt-3 max-w-md text-sm text-ink-muted">{note}</p>{/if}
</section>
