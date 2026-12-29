/** Asks the server to fetch a course's aerial view. Rejects with the message to show. */
export async function fetchAerial(id: number): Promise<string> {
	// carries on if the page is left right after saving
	const res = await fetch(`/admin/golf/${id}/aerial`, { method: 'POST', keepalive: true }).catch(
		() => null
	);
	if (!res) throw new Error('The connection dropped.');
	const body = await res.json().catch(() => null);
	if (!res.ok) throw new Error(body?.message ?? 'The aerial view couldn’t be fetched.');
	return body.key;
}
