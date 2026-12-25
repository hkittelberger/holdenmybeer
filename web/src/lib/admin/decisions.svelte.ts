import { invalidateAll } from '$app/navigation';
import type { Decision } from '$lib/song-tools';

export async function getJson<T>(url: string): Promise<T> {
	const res = await fetch(url);
	if (!res.ok) throw new Error(await reason(res));
	return res.json();
}
const reason = async (res: Response): Promise<string> =>
	(await res.json().catch(() => null))?.message ?? `HTTP ${res.status}`;

interface Job {
	mark: string;
	decision: Decision;
	add?: string;
}

/**
 * Saves decisions one request at a time. Regrouping takes a few seconds, so
 * whatever is clicked meanwhile waits and then goes out as one batch.
 */
export class DecisionQueue {
	busy = $state(false);
	error = $state('');
	/** what is being saved, by the row's own key → what to call it */
	marks = $state<Record<string, string>>({});
	/** goes up after every save, so open lists know to reload */
	version = $state(0);
	#waiting: Job[] = [];

	send(mark: string, label: string, decision: Decision, add?: string): void {
		if (this.marks[mark]) return;
		this.marks[mark] = label;
		this.error = '';
		this.#waiting.push({ mark, decision, add });
		if (!this.busy) void this.#run();
	}

	async #run(): Promise<void> {
		this.busy = true;
		while (this.#waiting.length) {
			// an added album is its own request
			const alone = this.#waiting.findIndex((j) => j.add);
			const jobs = this.#waiting.splice(0, alone === 0 ? 1 : alone > 0 ? alone : 50);
			try {
				await this.#post(jobs);
			} catch (e) {
				if (jobs.length === 1) this.error = (e as Error).message;
				// one bad decision fails its whole batch: find out which
				else
					for (const job of jobs)
						await this.#post([job]).catch((e: Error) => (this.error = e.message));
			}
			await invalidateAll();
			this.version++;
			for (const job of jobs) delete this.marks[job.mark];
		}
		this.busy = false;
	}

	async #post(jobs: Job[]): Promise<void> {
		const res = await fetch('/music/admin/decide', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ decisions: jobs.map((j) => j.decision), add: jobs[0].add })
		});
		if (!res.ok) throw new Error(await reason(res));
	}
}

export const plural = (n: number, one: string, many = one + 's'): string =>
	`${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
