// Redraws everything that can't read CSS from the colours in
// src/routes/palette.css: tab icon, app icons, share image, web manifest and
// the browser bar colour in src/lib/seo.ts. Also prints every colour as hex.
//
//   npm run brand            (downloads a small browser the first time)
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { delimiter, dirname, join } from 'node:path';

const web = join(import.meta.dirname, '..');
const read = (p) => readFileSync(join(web, p), 'utf8');
const write = (p, data) => {
	writeFileSync(join(web, p), data);
	console.log('wrote', p);
};

// npx puts its own node_modules/.bin on the PATH; load Playwright from there
function playwright() {
	for (const bin of process.env.PATH.split(delimiter)) {
		if (!bin.endsWith(join('node_modules', '.bin'))) continue;
		try {
			return createRequire(join(dirname(bin), 'x.js'))('playwright');
		} catch {
			/* next one */
		}
	}
	throw new Error('Run this with: npm run brand');
}

const css = read('src/routes/palette.css').replace('@theme static', ':root');
const names = [...new Set(css.match(/--(?:text-)?color-[a-z0-9-]+(?=:)/g))];

const browser = await playwright().chromium.launch();
try {
	const page = await browser.newPage();
	await page.setContent(`<style>${css}</style>`);
	const hex = await page.evaluate((names) => {
		const cx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
		return Object.fromEntries(
			names.map((n) => {
				const el = document.body.appendChild(document.createElement('i'));
				el.style.color = `var(${n})`;
				cx.fillStyle = getComputedStyle(el).color;
				cx.fillRect(0, 0, 1, 1);
				const rgb = [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3);
				return [n, '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('')];
			})
		);
	}, names);
	const paper = hex['--color-paper'];
	const ink = hex['--color-ink'];
	const mark = hex['--color-mark'];

	const path = read('src/lib/components/Mark.svelte').match(/\sd="([^"]+)"/)[1];
	const svg = (fill, size) =>
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}" role="img" aria-label="HK">
  <title>HK</title>
  <path fill="${fill}" fill-rule="evenodd" d="${path}"/>
</svg>
`;
	async function png(width, height, html, style = '') {
		await page.setViewportSize({ width, height });
		await page.setContent(
			`<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@600&display=block"><body style="margin:0;height:${height}px;display:flex;align-items:center;justify-content:center;${style}">${html}`,
			{ waitUntil: 'networkidle' }
		);
		await page.evaluate(() => document.fonts.ready);
		return page.screenshot({ omitBackground: true });
	}

	write('static/favicon.svg', svg(mark, 64));

	// app icons: the mark reversed out, inside the safe area of a round crop
	for (const [file, size] of [
		['apple-touch-icon.png', 180],
		['icon-192.png', 192],
		['icon-512.png', 512]
	])
		write(`static/${file}`, await png(size, size, svg(paper, size * 0.75), `background:${mark}`));

	// favicon.ico: a small header, then one PNG per size
	const sizes = [16, 32, 48];
	const images = [];
	for (const s of sizes) images.push(await png(s, s, svg(mark, s)));
	const head = Buffer.alloc(6 + 16 * sizes.length);
	head.writeUInt16LE(1, 2);
	head.writeUInt16LE(sizes.length, 4);
	let offset = head.length;
	sizes.forEach((s, i) => {
		const at = 6 + 16 * i;
		head.writeUInt8(s, at);
		head.writeUInt8(s, at + 1);
		head.writeUInt16LE(1, at + 4);
		head.writeUInt16LE(32, at + 6);
		head.writeUInt32LE(images[i].length, at + 8);
		head.writeUInt32LE(offset, at + 12);
		offset += images[i].length;
	});
	write('static/favicon.ico', Buffer.concat([head, ...images]));

	write(
		'static/og-image.png',
		await png(
			1200,
			630,
			`${svg(mark, 124)}<span style="margin-right:-.14em">HOLDENMYBEER</span>`,
			`gap:36px;background:${paper};color:${ink};font:600 78px 'IBM Plex Mono';letter-spacing:.14em`
		)
	);

	write(
		'static/site.webmanifest',
		read('static/site.webmanifest').replace(/("(?:background|theme)_color": ")[^"]+/g, `$1${paper}`)
	);
	write('src/lib/seo.ts', read('src/lib/seo.ts').replace(/(THEME_COLOR = ')[^']+/, `$1${paper}`));

	console.log('\nColours now:');
	for (const [n, v] of Object.entries(hex)) console.log(' ', v, n);
	console.log(
		'\nIf the pictures changed, raise ?v= in src/app.html (icons) and src/lib/seo.ts (share image).'
	);
} finally {
	await browser.close();
}
