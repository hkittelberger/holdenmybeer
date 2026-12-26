<script lang="ts">
	let {
		label,
		items
	}: {
		label: string;
		items: { text: string; run: () => void }[];
	} = $props();

	let open = $state(false);
	let root: HTMLElement;
	let trigger: HTMLButtonElement;

	function keydown(e: KeyboardEvent) {
		if (e.key !== 'Escape' || !open) return;
		open = false;
		trigger.focus();
	}
</script>

<svelte:window
	onkeydown={keydown}
	onpointerdown={(e) => {
		if (open && !root.contains(e.target as Node)) open = false;
	}}
/>

<div
	bind:this={root}
	class="relative"
	onfocusout={(e) => {
		if (e.relatedTarget && !root.contains(e.relatedTarget as Node)) open = false;
	}}
>
	<button
		bind:this={trigger}
		type="button"
		aria-label={label}
		aria-expanded={open}
		onclick={() => (open = !open)}
		class="grid size-9 place-items-center rounded-sm border text-[18px] leading-none transition-colors duration-150 hover:border-copper hover:text-copper {open
			? 'border-copper text-copper'
			: 'border-transparent text-ink-muted'}"
	>
		<span aria-hidden="true">⋯</span>
	</button>
	{#if open}
		<ul
			class="absolute top-full right-0 z-20 mt-1 w-max max-w-[min(280px,75vw)] rounded-[3px] border border-border-strong bg-raised py-1 shadow-[0_8px_24px_rgb(from_var(--color-shade)_r_g_b_/_.18)]"
		>
			{#each items as item (item.text)}
				<li>
					<button
						type="button"
						onclick={() => {
							open = false;
							trigger.focus();
							item.run();
						}}
						class="block min-h-10 w-full px-4 py-2 text-left text-[13px] hover:bg-rowhover hover:text-copper focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-copper"
					>
						{item.text}
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</div>
