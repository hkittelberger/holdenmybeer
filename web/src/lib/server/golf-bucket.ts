import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import type { RequestEvent } from '@sveltejs/kit';
import type { PhotoBucket } from './golf-photos';

/**
 * The photo bucket. On a local server only with GOLF_BUCKET=real (see
 * vite.config.ts): the stand-in on this computer would lose the files the
 * database points at, so there uploads are refused instead.
 */
export const photoBucket = (platform: RequestEvent['platform']): PhotoBucket | undefined =>
	dev && env.GOLF_BUCKET !== 'real' ? undefined : platform?.env?.GOLF_PHOTOS;
