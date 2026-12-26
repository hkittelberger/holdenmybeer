/** Shapes the admin rating form shares with the server. */
import type { AlbumFull } from './spotify-types';

export type AlbumRole = 'lead' | 'package' | 'edition';

/** One stored review with every album it covers, the lead first. */
export interface ReviewRecord {
	id: number;
	rating: number;
	date_rated: string | null;
	review_notes: string | null;
	showcase_rank: number | null;
	/** years seen live, oldest first, all in one badge */
	concert_years: number[];
	top_songs: { uri: string; name: string | null }[];
	albums: (AlbumFull & { role: AlbumRole })[];
}
