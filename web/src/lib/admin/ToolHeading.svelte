<script lang="ts">
	let { title, note }: { title: string; note: string } = $props();
</script>

<h2
	class="u-caps mt-10 font-display text-[26px] font-bold"
	style="font-variation-settings:'wdth' 116"
>
	{title}
</h2>
<p class="u-caps font-mono text-[10px] tracking-[0.1em] text-ink-faint">{note}</p>
