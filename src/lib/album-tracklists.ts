/**
 * Full album tracklists. The database otherwise holds only tracks that were
 * played, but song matching and the album popup need whole albums.
 *
 * Spotify's batch endpoint (`/v1/albums?ids=`, up to 20) carries the first 50
 * tracks of each album; longer albums need one more call per 50 tracks.
 */

import type { Client } from "pg";
import { ForbiddenError, NotFoundError, QuotaExceededError, releaseDate } from "./spotify.js";
import type { SpotifyAlbum, SpotifyArtistRef } from "./spotify.js";

const ALBUMS_PER_CALL = 20;
const TRACKS_PER_PAGE = 50;

interface AlbumTrack {
  id: string;
  uri: string;
  name: string;
  duration_ms: number;
  track_number: number | null;
  disc_number: number | null;
  artists: SpotifyArtistRef[];
}
interface TrackPage {
  items: (AlbumTrack | null)[];
  next: string | null;
}
type FullAlbum = SpotifyAlbum & { tracks: TrackPage };

export interface TracklistRun {
  resolved: number;
  notFound: number;
  failed: number;
  stoppedOn: "budget" | "quota" | "deadline" | null;
}
interface Limits {
  /** Counts the call against the budget. */
  get: <T>(path: string) => Promise<T>;
  callsLeft: () => number;
  pastDeadline: () => boolean;
}

/** Albums whose tracklist is still missing. One-track releases need none, and
 *  folded copies of another album (see rebuild_songs) are never shown. */
const QUEUED = `al.tracklist_fetched_at is null and al.total_tracks > 1
  and coalesce(al.canonical_id, al.id) = al.id`;

export async function tracklistsRemaining(client: Client): Promise<number> {
  const { rows } = await client.query<{ n: number }>(
    `select count(*)::int as n from albums al where ${QUEUED}`,
  );
  return rows[0].n;
}

/** Fetch and store tracklists, most-played albums first, until a limit is hit. */
export async function fetchTracklists(client: Client, lim: Limits): Promise<TracklistRun> {
  const run: TracklistRun = { resolved: 0, notFound: 0, failed: 0, stoppedOn: null };
  let perCall = ALBUMS_PER_CALL;

  const { rows: queue } = await client.query<{ id: string }>(
    `select al.id
       from albums al
       left join tracks t on t.album_id = al.id
       left join plays p on p.track_uri = t.uri
      where ${QUEUED}
      group by al.id
      order by count(p.id) desc, al.id
      limit $1`,
    // one more than the budget can cover, so running out reports as "budget"
    [lim.callsLeft() * ALBUMS_PER_CALL + 1],
  );

  let at = 0;
  while (at < queue.length && !run.stoppedOn) {
    if (lim.callsLeft() <= 0) run.stoppedOn = "budget";
    else if (lim.pastDeadline()) run.stoppedOn = "deadline";
    if (run.stoppedOn) break;

    const ids = queue.slice(at, at + perCall).map((r) => r.id);
    let albums: (FullAlbum | null)[];
    try {
      albums =
        perCall > 1
          ? (await lim.get<{ albums: (FullAlbum | null)[] }>(`/albums?ids=${ids.join(",")}`)).albums
          : [await lim.get<FullAlbum>(`/albums/${ids[0]}`)];
    } catch (err) {
      if (err instanceof QuotaExceededError) {
        run.stoppedOn = "quota";
        break;
      }
      if (err instanceof ForbiddenError && perCall > 1) {
        console.warn("batch album endpoint refused — fetching albums one at a time");
        perCall = 1;
        continue;
      }
      if (err instanceof NotFoundError && perCall === 1) albums = [null];
      else {
        run.failed += ids.length;
        console.error(`albums ${ids[0]}…: ${(err as Error).message}`);
        at += ids.length;
        continue;
      }
    }
    at += ids.length;

    // An album is stored only once all its pages are in; one cut short by a
    // limit stays queued for the next run.
    const ready: { id: string; album: FullAlbum }[] = [];
    const gone: string[] = [];
    for (const [i, id] of ids.entries()) {
      const album = albums[i];
      if (!album?.name?.trim()) {
        gone.push(id);
        continue;
      }
      try {
        let more = !!album.tracks.next;
        while (more && !run.stoppedOn) {
          if (lim.callsLeft() <= 0) run.stoppedOn = "budget";
          else if (lim.pastDeadline()) run.stoppedOn = "deadline";
          else {
            const page = await lim.get<TrackPage>(
              `/albums/${id}/tracks?limit=${TRACKS_PER_PAGE}&offset=${album.tracks.items.length}`,
            );
            album.tracks.items.push(...page.items);
            more = !!page.next && page.items.length > 0;
          }
        }
        if (!more) ready.push({ id, album });
      } catch (err) {
        if (err instanceof QuotaExceededError) run.stoppedOn = "quota";
        else {
          run.failed++;
          console.error(`album ${id}: ${(err as Error).message}`);
        }
      }
    }

    if (gone.length) {
      await client.query("update albums set tracklist_fetched_at = now() where id = any($1)", [gone]);
      run.notFound += gone.length;
    }
    try {
      if (ready.length) await storeAlbums(client, ready);
      run.resolved += ready.length;
    } catch (err) {
      // one bad record must not hold back the rest of its batch
      console.error(`batch store failed, retrying one by one: ${(err as Error).message}`);
      for (const one of ready) {
        try {
          await storeAlbums(client, [one]);
          run.resolved++;
        } catch (e) {
          run.failed++;
          console.error(`album ${one.id}: ${(e as Error).message}`);
        }
      }
    }
  }
  return run;
}

async function storeAlbums(
  client: Client,
  list: { id: string; album: FullAlbum }[],
): Promise<void> {
  const albums = list.map(({ id, album }) => {
    const items = album.tracks.items.filter((t) => t !== null);
    return {
      id,
      album_type: album.album_type ?? null,
      total_tracks: album.total_tracks,
      total_duration_ms:
        items.length >= (album.total_tracks ?? Infinity)
          ? items.reduce((s, t) => s + t.duration_ms, 0)
          : null,
      release_date: releaseDate(album.release_date, album.release_date_precision),
      cover_url: album.images?.[0]?.url ?? null,
    };
  });
  const byUri = new Map(
    list.flatMap(({ id, album }) =>
      album.tracks.items
        .filter((t) => t !== null)
        .filter((t) => t.uri?.startsWith("spotify:track:") && t.name?.trim())
        .map((t) => {
          const lead = t.artists?.[0]?.name?.trim() ? t.artists[0] : null;
          return [
            t.uri,
            {
              uri: t.uri,
              id: t.id,
              name: t.name,
              album_id: id,
              duration_ms: t.duration_ms,
              track_number: t.track_number,
              disc_number: t.disc_number,
              artist_id: lead?.id ?? null,
              artist_uri: lead?.uri ?? null,
              artist_name: lead?.name ?? null,
            },
          ] as const;
        }),
    ),
  );
  const tracks = JSON.stringify([...byUri.values()]);
  const TRACKS = `jsonb_to_recordset($1::jsonb) as x(uri text, id text, name text, album_id text,
    duration_ms int, track_number int, disc_number int,
    artist_id text, artist_uri text, artist_name text)`;

  await client.query("begin");
  try {
    await client.query(
      `insert into artists (id, uri, name)
       select distinct on (artist_id) artist_id, artist_uri, artist_name
         from ${TRACKS} where artist_id is not null
       on conflict (id) do nothing`,
      [tracks],
    );
    await client.query(
      `insert into tracks (uri, id, name, album_id, duration_ms, track_number, disc_number, last_refreshed)
       select uri, id, name, album_id, duration_ms, track_number, disc_number, now() from ${TRACKS}
       on conflict (uri) do update set
         id = excluded.id, name = excluded.name, album_id = excluded.album_id,
         duration_ms = excluded.duration_ms, track_number = excluded.track_number,
         disc_number = excluded.disc_number, last_refreshed = now()`,
      [tracks],
    );
    // one primary artist per track: its own lead artist
    await client.query(
      `delete from track_artists ta using ${TRACKS}
        where ta.track_uri = x.uri and ta.role = 'primary'
          and x.artist_id is not null and ta.artist_id <> x.artist_id`,
      [tracks],
    );
    await client.query(
      `insert into track_artists (track_uri, artist_id, role)
       select uri, artist_id, 'primary' from ${TRACKS} where artist_id is not null
       on conflict (track_uri, artist_id) do update set role = 'primary'`,
      [tracks],
    );
    await client.query(
      `update albums al set
         album_type = coalesce(x.album_type, al.album_type),
         total_tracks = coalesce(x.total_tracks, al.total_tracks),
         total_duration_ms = coalesce(x.total_duration_ms, al.total_duration_ms),
         release_date = coalesce(x.release_date, al.release_date),
         cover_url = coalesce(x.cover_url, al.cover_url),
         tracklist_fetched_at = now()
       from jsonb_to_recordset($1::jsonb) as x(id text, album_type text, total_tracks int,
         total_duration_ms int, release_date date, cover_url text)
       where al.id = x.id`,
      [JSON.stringify(albums)],
    );
    await client.query("commit");
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  }
}
