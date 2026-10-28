import { fail, redirect } from '@sveltejs/kit';
import { requireUser } from '#lib/server/auth/guard.ts';
import { localeOfPath } from '#lib/server/auth/next.ts';
import { fileTooLarge, importCollection } from '#lib/server/collection/import.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { Actions, PageServerLoad } from './$types';

/** Import a collection file (spec fase 4 §7.3): preview, then save. Works without JavaScript. */
export const load: PageServerLoad = ({ locals, url }) => {
	requireUser(locals, url);
	return {};
};

async function run(
	request: Request,
	userId: string,
	save: boolean
): Promise<ReturnType<typeof importCollection> | 'no-file' | 'too-large'> {
	const form = await request.formData();
	const file = form.get('file');
	if (!(file instanceof File) || file.size === 0) return 'no-file';
	if (fileTooLarge(file.size)) return 'too-large';
	return importCollection(db, getIndex(), userId, await file.text(), {
		mode: form.get('mode') === 'replace' ? 'replace' : 'add',
		save
	});
}

export const actions: Actions = {
	preview: async ({ locals, url, request }) => {
		const user = requireUser(locals, url);
		const outcome = await run(request, user.id, false);
		if (typeof outcome === 'string') return fail(400, { problem: outcome });
		if (outcome.status !== 'preview') return fail(400, { problem: outcome.status, outcome });
		return { outcome };
	},
	import: async ({ locals, url, request }) => {
		const user = requireUser(locals, url);
		const outcome = await run(request, user.id, true);
		if (typeof outcome === 'string') return fail(400, { problem: outcome });
		if (outcome.status !== 'saved') return fail(400, { problem: outcome.status, outcome });
		redirect(
			303,
			`/${localeOfPath(url.pathname) ?? 'en'}/collection?imported=${outcome.preview.copies}`
		);
	}
};
