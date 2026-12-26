<script lang="ts">
	import Sleeve from './Sleeve.svelte';
	import type { AlbumBehind } from '../../routes/music/+page.server';

	let {
		album,
		behind,
		year = null,
		shadow = '0 2px 6px rgb(from var(--color-shade) r g b / .3)'
	}: {
		/** the album in front */
		album: Omit<AlbumBehind, 'artist'> & { artist?: string };
		behind: AlbumBehind;
		year?: number | string | null;
		shadow?: string;
	} = $props();

	const alt = (a: { name: string; artist?: string }) =>
		`${a.name}${a.artist ? ` by ${a.artist}` : ''} — album cover`;
</script>

<!-- both covers inside one square: the front at the bottom left, the other
     looking out behind it at the top and right -->
<div class="relative aspect-square w-full">
	<div class="absolute top-0 right-0 w-[84%] brightness-[.82]" style="box-shadow:{shadow}">
		<Sleeve album={behind} cover={behind.cover_url} alt={alt(behind)} />
	</div>
	<div class="absolute bottom-0 left-0 w-[84%]" style="box-shadow:{shadow}">
		<Sleeve {album} cover={album.cover_url} alt={alt(album)} {year} />
	</div>
</div>
