<!-- Instead of the map, when it can't load or the browser can't draw it. -->
<script lang="ts">
	let { onretry, onlist }: { onretry: () => void; onlist: () => void } = $props();

	const button = 'min-h-[38px] rounded-sm px-[17px] text-[14px] leading-5 max-[780px]:min-h-11';
</script>

<div role="alert" class="mat bg-paper">
	<div
		class="rounded-[3px] border border-dashed border-border-strong px-6 py-[60px] text-center max-[780px]:px-5 max-[780px]:py-11"
	>
		<p class="u-caps font-mono text-[11px] leading-[14px] tracking-[0.16em] text-ink-faint">Map</p>
		<h3
			class="u-caps mt-[9px] font-display text-2xl leading-7 font-bold text-ink max-[780px]:text-[21px] max-[780px]:leading-[25px]"
			style="font-variation-settings:'wdth' 118"
		>
			The map didn’t load
		</h3>
		<p class="mt-[9px] text-[15px] leading-[22px] text-ink-muted">
			Search, filters and the full list still work.
		</p>
		<div class="mt-[18px] flex justify-center gap-2.5">
			<button
				type="button"
				onclick={onretry}
				class="{button} bg-ink text-raised hover:bg-copper hover:text-copper-text">Try again</button
			>
			<button
				type="button"
				onclick={onlist}
				class="{button} border border-border-strong bg-raised text-ink hover:border-copper hover:text-copper"
				>Go to the list</button
			>
		</div>
	</div>
</div>
