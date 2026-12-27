// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
	namespace App {
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		interface PageState {
			/** the course just deleted, for the list to mention once */
			deleted?: string;
		}
		interface Platform {
			env?: {
				DATABASE_URL: string;
				ADMIN_PASSWORD: string;
				ADMIN_SECRET: string;
				/** R2: golf photos and aerial views */
				GOLF_PHOTOS?: import('$lib/server/golf-photos').PhotoBucket;
			};
			context?: { waitUntil(promise: Promise<unknown>): void };
			caches?: CacheStorage;
		}
	}
}

export {};
