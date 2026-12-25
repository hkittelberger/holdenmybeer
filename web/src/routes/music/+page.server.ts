import { withPool } from '$lib/server/db';
import { loadAlbums } from '$lib/server/album-detail';
import type { PageServerLoad } from './$types';

export interface CatalogueTrack {
	uri: string;
	name: string;
	duration_ms: number;
	disc_number: number | null;
	track_number: number | null;
	plays: number; // all plays of the song, from any release
	pct: number; // this track's share of the album's total plays
	exclusive: boolean; // on no other edition of the album
}

export interface AlbumEdition {
	id: string;
	label: string; // 'Original', 'Deluxe', …
	rating: number | null;
}

export interface CatalogueAlbum {
	id: string;
	name: string;
	artist: string;
	artist_id: string | null;
	cover_url: string | null;
	accent_1: string | null;
	accent_2: string | null;
	release_date: string | null;
	rating: number | null; // null = in the listening record but not the ratings index
	date_rated: string | null;
	review_notes: string | null;
	showcase_rank: number | null;
	lifetime_minutes: number; // songs whose home is this album; same as Top Albums
	total_minutes: number; // every song on the album, each once
	plays: number; // ≈ total minutes ÷ album runtime
	first_listened: string | null;
	length_ms: number; // album runtime (real when fully resolved, else estimated)
	length_estimated: boolean;
	total_tracks: number; // may exceed tracks.length until metadata resolves
	top_songs: string[];
	tracks: CatalogueTrack[];
	badges: string[];
	editions: AlbumEdition[]; // base first; empty when there is only one
}

export const load: PageServerLoad = async () => ({
	albums: await withPool((pool) => loadAlbums(pool))
});
