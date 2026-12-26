<script lang="ts">
	import Sleeve from './Sleeve.svelte';
	import type { AlbumBehind } from '../../routes/music/+page.server';

	let {
		album,
		behind,
		onswitch,
		busy = false
	}: {
		/** the open album, in front */
		album: AlbumBehind;
		behind: AlbumBehind;
		/** bring the other album to the front */
		onswitch?: (albumId: string) => void;
		busy?: boolean;
	} = $props();

	// Always in the same order in the page, whichever is in front: moving the
	// elements would restart the images and cut the swap animation short.
	const covers = $derived([album, behind].sort((a, b) => (a.id < b.id ? -1 : 1)));
</script>

<!-- the back cover shows 44px at the side, enough to tap; it takes the button's
     hover and focus ring, so the ring moves with it -->
<div
	class="relative h-[108px] w-[140px] shrink-0 [--front:96px] max-[359px]:h-[80px] max-[359px]:w-[112px] max-[359px]:[--front:68px] sm:h-[164px] sm:w-[196px] sm:[--front:152px]"
>
	{#if onswitch}
		<button
			type="button"
			aria-label="Switch to {behind.name}"
			title="Switch to {behind.name}"
			aria-busy={busy}
			onclick={() => onswitch(behind.id)}
			class="peer absolute top-0 right-0 z-10 size-(--front) cursor-pointer outline-none!"
		></button>
	{/if}
	{#each covers as a (a.id)}
		{@const front = a.id === album.id}
		<div
			class="absolute top-0 left-0 size-(--front) overflow-hidden shadow-[0_10px_26px_rgb(from_var(--color-shade)_r_g_b_/_.45)] transition-[transform,filter,outline-color] duration-300 ease-[cubic-bezier(.22,.7,.2,1)]
				{front
				? 'z-20 translate-y-[12px]'
				: 'pointer-events-none translate-x-[44px] outline-2 outline-transparent brightness-[.7] peer-hover:translate-x-[50px] peer-hover:outline-copper-light peer-hover:brightness-100 peer-focus-visible:translate-x-[50px] peer-focus-visible:outline-copper-light peer-focus-visible:brightness-100'}"
		>
			<Sleeve album={a} cover={a.cover_url} alt="{a.name} by {a.artist} — album cover" />
		</div>
	{/each}
</div>
