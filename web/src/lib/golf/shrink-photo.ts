/** Makes a picked photo small and private before it leaves the browser. Browser only. */
import { PHOTO_SIDE, jpegProblem, stripJpeg } from './jpeg';

const TARGET = 300_000;

/** The message is for the curator. */
export class PhotoError extends Error {}

export async function shrinkPhoto(file: File): Promise<Blob> {
	let picture: ImageBitmap;
	try {
		// turned the right way up, since the note saying which way goes too
		picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
	} catch {
		const heic = /hei[cf]/i.test(`${file.type} ${file.name}`);
		throw new PhotoError(
			heic
				? 'This browser can’t read HEIC photos. Save it as a JPEG and choose that.'
				: 'This browser can’t read that file. Choose a JPEG, PNG or WebP.'
		);
	}
	try {
		let side = Math.min(PHOTO_SIDE, Math.max(picture.width, picture.height));
		let smallest: Uint8Array<ArrayBuffer> | undefined;
		for (const quality of [0.86, 0.78, 0.7, 0.62, 0.7, 0.6]) {
			const scale = side / Math.max(picture.width, picture.height);
			const canvas = document.createElement('canvas');
			canvas.width = Math.max(1, Math.round(picture.width * scale));
			canvas.height = Math.max(1, Math.round(picture.height * scale));
			const ctx = canvas.getContext('2d')!;
			ctx.fillStyle = 'white'; // behind a see-through PNG
			ctx.fillRect(0, 0, canvas.width, canvas.height);
			ctx.imageSmoothingQuality = 'high';
			ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
			const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
			if (!blob) break;
			smallest = stripJpeg(new Uint8Array(await blob.arrayBuffer()));
			if (smallest.length <= TARGET) break;
			if (quality === 0.62) side = Math.round(side * 0.75); // very busy picture: fewer pixels
		}
		if (!smallest || jpegProblem(smallest))
			throw new PhotoError('That photo couldn’t be made small enough. Try another one.');
		return new Blob([smallest], { type: 'image/jpeg' });
	} finally {
		picture.close();
	}
}
