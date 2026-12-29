<!-- Plays the years on the map: a button, then a bar with a slider. -->
<script lang="ts">
	import { tick } from 'svelte';

	let {
		year = $bindable(),
		first,
		last,
		count,
		onmove
	}: {
		/** the year shown; null when it is closed */
		year: number | null;
		first: number;
		last: number;
		/** how many courses were played by the end of it */
		count: number;
		/** it opens, or somebody picks a year */
		onmove: () => void;
	} = $props();

	let running = $state(false);
	let opener = $state<HTMLButtonElement>();
	let toggler = $state<HTMLButtonElement>();

	$effect(() => {
		if (year === null) running = false; // the map closes it too
		if (!running) return;
		const timer = setInterval(() => {
			if (year !== null && year < last) year++;
			if (year === null || year >= last) running = false;
		}, 700);
		return () => clearInterval(timer);
	});

	async function open() {
		onmove();
		year = first;
		// with less motion it waits to be stepped through
		running = !matchMedia('(prefers-reduced-motion: reduce)').matches;
		await tick();
		toggler?.focus({ preventScroll: true });
	}
	async function close() {
		year = null;
		await tick();
		opener?.focus({ preventScroll: true });
	}
	function toggle() {
		if (!running && year !== null && year >= last) year = first;
		running = !running;
	}

	const part = $derived(year === null ? 0 : (year - first) / Math.max(1, last - first));
	const button =
		'rounded-sm border border-border-strong bg-raised font-mono hover:border-copper hover:text-copper';
</script>

{#if year === null}
	<button
		bind:this={opener}
		type="button"
		onclick={open}
		aria-label="Play the years, {first} to {last}"
		class="{button} absolute bottom-4 left-4 z-[5] min-h-8 px-3 text-[11px] tracking-[0.08em] whitespace-nowrap text-ink-muted max-[780px]:bottom-3 max-[780px]:left-3 max-[780px]:min-h-11"
		><span aria-hidden="true" class="mr-3.5">▶</span>{first}–{last}</button
	>
{:else}
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<div
		role="group"
		aria-label="Years"
		onkeydown={(e) => e.key === 'Escape' && close()}
		class="absolute right-4 bottom-4 left-4 z-[6] flex items-center gap-3.5 rounded-[3px] border border-border-strong bg-raised py-2.5 pr-1.5 pl-3 text-ink max-[780px]:right-3 max-[780px]:bottom-3 max-[780px]:left-3 max-[780px]:flex-wrap max-[780px]:gap-x-2 max-[780px]:gap-y-0 max-[780px]:py-1.5 max-[780px]:pl-1.5 min-[1180px]:right-auto min-[1180px]:w-[660px]"
	>
		<button
			bind:this={toggler}
			type="button"
			onclick={toggle}
			aria-label={running ? 'Pause' : 'Play'}
			class="{button} grid size-9 shrink-0 place-items-center text-[13px] leading-none max-[780px]:size-11"
			>{running ? '❚❚' : '▶'}</button
		>
		<!-- not read out every 700ms, only where it stops -->
		<p
			aria-live={running ? 'off' : 'polite'}
			class="font-mono max-[780px]:flex-1 min-[780px]:w-[118px]"
		>
			<span class="block text-[20px] leading-[22px] font-medium">{year}</span>
			<span class="block text-[12px] leading-[15px] text-ink-muted"
				>{count} {count === 1 ? 'course' : 'courses'}</span
			>
		</p>
		<div class="max-[780px]:order-last max-[780px]:w-full max-[780px]:pr-1.5 min-[780px]:flex-1">
			<div class="relative h-6 max-[780px]:h-11">
				<div
					class="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-border-disabled"
				></div>
				<div
					class="absolute top-1/2 left-0 h-1 -translate-y-1/2 rounded-full bg-copper"
					style="width:{part * 100}%"
				></div>
				<input
					type="range"
					aria-label="Year"
					aria-valuetext="{year}, {count} {count === 1 ? 'course' : 'courses'}"
					min={first}
					max={last}
					value={year}
					oninput={(e) => {
						running = false;
						year = e.currentTarget.valueAsNumber;
						onmove();
					}}
				/>
			</div>
			<div
				aria-hidden="true"
				class="flex justify-between font-mono text-[11px] leading-[13px] text-ink-muted max-[780px]:-mt-1.5 max-[780px]:pb-1"
			>
				<span>{first}</span>
				{#if last - first > 1}<span>{Math.round((first + last) / 2)}</span>{/if}
				<span>{last}</span>
			</div>
		</div>
		<button
			type="button"
			aria-label="Close the year slider"
			onclick={close}
			class="grid size-8 shrink-0 place-items-center font-mono text-[18px] leading-none hover:text-copper focus-visible:-outline-offset-2 max-[780px]:size-11"
			>×</button
		>
	</div>
{/if}

<style>
	/* The browser's own slider with the site's handle; the track is drawn under it. */
	input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		margin: 0;
		appearance: none;
		background: none;
		cursor: pointer;
		touch-action: pan-y;
		--size: 16px;
	}
	@media (max-width: 779.98px) {
		input {
			--size: 24px;
		}
	}
	input::-webkit-slider-thumb {
		appearance: none;
		width: var(--size);
		height: var(--size);
		border: 1px solid var(--color-copper-deep);
		border-radius: 99px;
		background: var(--color-field);
	}
	input::-moz-range-thumb {
		box-sizing: border-box;
		width: var(--size);
		height: var(--size);
		border: 1px solid var(--color-copper-deep);
		border-radius: 99px;
		background: var(--color-field);
	}
	input:focus-visible {
		outline: none;
	}
	input:focus-visible::-webkit-slider-thumb {
		outline: 2px solid var(--color-copper);
		outline-offset: 2px;
	}
	input:focus-visible::-moz-range-thumb {
		outline: 2px solid var(--color-copper);
		outline-offset: 2px;
	}
</style>
