/** Names for an album and, when it is packaged, the one behind it. */
import type { AlbumBehind } from '../../routes/music/+page.server';

interface Packaged {
	name: string;
	artist: string;
	behind: AlbumBehind | null;
}

/** "Mezmerize + Hypnotize", or just the album's own name */
export const packageName = (a: Pick<Packaged, 'name' | 'behind'>): string =>
	a.behind ? `${a.name} + ${a.behind.name}` : a.name;

export const packageArtist = (a: Packaged): string =>
	a.behind && a.behind.artist !== a.artist ? `${a.artist} + ${a.behind.artist}` : a.artist;
