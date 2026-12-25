/** Shapes shared by the curator's song and edition tools, server and client. */

export type Decision =
	/** `song` joins the song `into` belongs to */
	| { op: 'merge'; song: string; into: string }
	/** settle a review: these two are different songs */
	| { op: 'keep'; song: string; against: string }
	/** take one version out of a merged song */
	| { op: 'separate'; track: string }
	| { op: 'link'; album: string; to: string }
	| { op: 'unlink'; album: string }
	| { op: 'base'; album: string }
	/** two releases of one and the same album */
	| { op: 'copy'; album: string; to: string }
	| { op: 'uncopy'; album: string }
	| { op: 'undo'; kind: 'song' | 'edition'; at: string };

export interface SongVersion {
	uri: string;
	name: string;
	artist: string | null;
	album: string | null;
	cover_url: string | null;
	year: string | null;
	duration_ms: number | null;
	plays: number;
}
export interface SongReview {
	key: string;
	against_key: string;
	reason: string;
	/** plays are the whole song's; `releases` is how many versions it has */
	song: SongVersion & { releases: number };
	against: SongVersion & { releases: number };
}
export interface SongWithVersions {
	key: string;
	name: string;
	artist: string | null;
	versions: SongVersion[];
}
export interface AlbumChoice {
	id: string;
	name: string;
	artist: string | null;
	cover_url: string | null;
	year: string | null;
	total_tracks: number | null;
}
export interface EditionFamily {
	id: string;
	editions: (AlbumChoice & {
		is_base: boolean;
		rating: number | null;
		copies: { id: string; name: string; year: string | null; total_tracks: number | null }[];
	})[];
}
export interface DecisionLog {
	kind: 'song' | 'edition';
	at: string;
	text: string;
}
