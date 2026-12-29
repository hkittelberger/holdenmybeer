/** MapLibre, its worker and its CSS. About 1 MB, so ask for it only when a map is needed. Browser only. */
export async function loadMapLibre() {
	const [lib, worker] = await Promise.all([
		import('maplibre-gl'),
		// version 6 needs its worker bundled by Vite, from our own address (`worker-src 'self'`)
		import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'),
		import('maplibre-gl/dist/maplibre-gl.css')
	]);
	lib.setWorkerUrl(worker.default);
	return lib;
}
