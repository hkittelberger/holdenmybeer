/** Sends JSON to one of the site's own endpoints. Rejects with the message to show. */
export async function postJson<T>(url: string, body: object): Promise<T> {
	const res = await fetch(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	}).catch(() => null);
	if (!res) throw new Error('The connection dropped.');
	const data = await res.json().catch(() => null);
	if (!res.ok) throw new Error(data?.message ?? 'Something went wrong.');
	return data;
}
