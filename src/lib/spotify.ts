/**
 * Spotify Web API helpers — Client Credentials (app-only) flow.
 *
 * Distinct from the logger's Authorization-Code + refresh-token flow: same
 * app credentials, different grant type, no user context. Used by the BP2
 * metadata backfill and (later) the BP6 admin catalogue search.
 *
 * NOTE: batch endpoints (`/v1/albums?ids=` …) returned 403 for this app until
 * Spotify's December 2026 change. `/v1/albums?ids=` is confirmed working as of
 * 2026-12-24; callers should still handle ForbiddenError.
 */

const TOKEN_URL = "https://accounts.spotify.com/api/token";
const API_BASE = "https://api.spotify.com/v1";

let cached: { token: string; expiresAt: number } | null = null;

export async function getAppToken(): Promise<string> {
  if (cached && Date.now() < cached.expiresAt - 60_000) return cached.token;

  const id = process.env.SPOTIFY_CLIENT_ID;
  const secret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!id || !secret) throw new Error("SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET not set");

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"),
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
  });
  if (!res.ok) {
    throw new Error(`token request failed: ${res.status} ${await res.text()}`);
  }
  const data = (await res.json()) as { access_token: string; expires_in: number };
  cached = {
    token: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
  return cached.token;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class NotFoundError extends Error {}
export class ForbiddenError extends Error {}
export class QuotaExceededError extends Error {
  retryAfterSec: number;
  constructor(retryAfterSec: number) {
    super(
      `Spotify 429 QUOTA_EXCEEDED — Retry-After ${retryAfterSec}s ` +
        `(~${(retryAfterSec / 3600).toFixed(1)}h). This is a rolling/daily quota lock. ` +
        `Stop until it clears, then re-run — the script is resumable and picks up ` +
        `where it left off. Consider a lower --rps.`,
    );
    this.retryAfterSec = retryAfterSec;
  }
}

/**
 * Process-wide request pacing. Spotify's limit is undocumented and this
 * app's quota is small, so the limiter is deliberately one-directional:
 * it starts at the requested rate and only ever *slows down* — every 429
 * multiplies the gap and it never speeds back up within a run. Combined
 * with low concurrency this keeps us far under the rolling window and can't
 * spiral into the escalating-ban behaviour that a naive retry loop causes.
 */
let minGapMs = 500; // 2 req/s default
let nextSlot = 0;
let backoffs = 0;
export function setRps(rps: number): void {
  minGapMs = 1000 / Math.max(0.1, rps);
}
export function throttleState(): { reqPerSec: number; backoffs: number } {
  return { reqPerSec: Math.round((1000 / minGapMs) * 10) / 10, backoffs };
}
async function rateGate(): Promise<void> {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + minGapMs;
  if (wait > 0) await sleep(wait);
}
function slowDown(): void {
  backoffs++;
  minGapMs = Math.min(minGapMs * 1.8, 10_000); // floor of 0.1 req/s
  console.warn(
    `[throttle] 429 seen — slowing to ${throttleState().reqPerSec} req/s (backoff #${backoffs})`,
  );
}

// A short Retry-After is a rolling-window blip (wait it out, and slow down).
// Anything longer means the quota is spent for the day — bail, don't sleep.
const MAX_429_WAIT_SEC = 90;

/**
 * GET an API path (e.g. `/tracks/{id}`). Rate-gated, one-directional backoff.
 * Handles token refresh, brief 429s (honours Retry-After up to
 * MAX_429_WAIT_SEC and permanently slows the limiter), and 5xx with capped
 * exponential backoff. Throws NotFoundError on 404, QuotaExceededError on a
 * long 429.
 */
export async function apiGet<T>(path: string, attempt = 0): Promise<T> {
  await rateGate();
  const token = await getAppToken();
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (res.ok) return (await res.json()) as T;

  if (res.status === 404) throw new NotFoundError(path);
  if (res.status === 403) throw new ForbiddenError(`GET ${path} failed: 403`);

  if (res.status === 429) {
    const retryAfter = Number(res.headers.get("Retry-After") ?? "2");
    if (retryAfter > MAX_429_WAIT_SEC) throw new QuotaExceededError(retryAfter);
    slowDown();
    await sleep((retryAfter + 1) * 1000);
    return apiGet<T>(path, attempt);
  }

  if (res.status === 401) {
    cached = null; // force refresh
    if (attempt < 2) return apiGet<T>(path, attempt + 1);
  }

  if (res.status >= 500 && attempt < 5) {
    await sleep(Math.min(1000 * 2 ** attempt, 16_000));
    return apiGet<T>(path, attempt + 1);
  }

  throw new Error(`GET ${path} failed: ${res.status} ${await res.text()}`);
}

// ---- response shapes (only the fields we use) --------------------------------

export interface SpotifyImage {
  url: string;
  width: number | null;
  height: number | null;
}
export interface SpotifyArtistRef {
  id: string;
  uri: string;
  name: string;
}
export interface SpotifyAlbum {
  id: string;
  uri: string;
  name: string;
  images: SpotifyImage[];
  release_date: string | null;
  release_date_precision: "day" | "month" | "year" | null;
  total_tracks: number | null;
  album_type?: string | null;
  artists: SpotifyArtistRef[];
}
export interface SpotifyTrack {
  id: string;
  uri: string;
  name: string;
  duration_ms: number;
  track_number: number | null;
  disc_number: number | null;
  artists: SpotifyArtistRef[];
  album: SpotifyAlbum;
  is_local: boolean;
}
export interface SpotifyArtist extends SpotifyArtistRef {
  images: SpotifyImage[];
  genres: string[] | null;
}

export const idFromUri = (uri: string): string => uri.split(":")[2] ?? uri;

/** Spotify release_date + precision → a Postgres-safe date string or null. */
export function releaseDate(date: string | null, precision: string | null): string | null {
  // removed releases come back dated "0000", which Postgres rejects
  if (!date || date.startsWith("0000")) return null;
  if (precision === "day") return date;
  if (precision === "month") return `${date}-01`;
  if (precision === "year") return `${date}-01-01`;
  return date.length === 4 ? `${date}-01-01` : date;
}

/** Run `worker` over `items` with bounded concurrency. */
export async function runPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      await worker(items[i], i);
    }
  });
  await Promise.all(runners);
}
