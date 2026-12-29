/** What the add and edit pages' form actions share. */
import { fail, type RequestEvent } from '@sveltejs/kit';
import { COOKIE_NAME, tokenValid } from './auth';
import { CourseError, CourseGone, CourseLooksAdded, readCourse } from './golf-courses';
import type { CourseFields } from '$lib/golf/course';

/** Checks the login, runs it, and turns a refusal into a message for the form. */
export async function golfAction<T extends object>(
	{ cookies, request }: RequestEvent,
	work: (form: FormData) => Promise<T>
) {
	if (!(await tokenValid(cookies.get(COOKIE_NAME))))
		return fail(401, {
			error: 'Not saved. Your login has expired. Log in again in another tab, then save here.'
		});
	try {
		return await work(await request.formData());
	} catch (e) {
		if (e instanceof CourseLooksAdded) return fail(409, { error: `Not saved. ${e.message}` });
		if (e instanceof CourseGone) return fail(404, { error: `Not saved. ${e.message}` });
		if (e instanceof CourseError) return fail(400, { error: `Not saved. ${e.message}` });
		console.error('golf save failed', e);
		return fail(500, {
			error: 'Not saved. Something went wrong, and everything you entered is still here.'
		});
	}
}

export const jsonFrom = (form: FormData, key: string): unknown => {
	try {
		return JSON.parse(String(form.get(key) ?? 'null'));
	} catch {
		return null;
	}
};
export const courseFrom = (form: FormData): CourseFields => readCourse(jsonFrom(form, 'course'));
/** A chosen photo; null when there is none. */
export function photoFrom(form: FormData): File | null {
	const file = form.get('photo');
	if (file === null) return null;
	if (!(file instanceof File) || !file.size) throw new CourseError('The photo didn’t arrive.');
	return file;
}
export function idsFrom(form: FormData, key: string): number[] {
	const list = jsonFrom(form, key);
	return Array.isArray(list) ? list.filter((x) => Number.isInteger(x)) : [];
}
