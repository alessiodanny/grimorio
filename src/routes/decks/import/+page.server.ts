import { fail, redirect } from '@sveltejs/kit';
import { FORMATS } from '#lib/deck/formats.ts';
import { requireUser } from '#lib/server/auth/guard.ts';
import { localeOfPath } from '#lib/server/auth/next.ts';
import { db } from '#lib/server/db/index.ts';
import { deckSlug } from '#lib/server/deck/ids.ts';
import { DECK_LIMITS } from '#lib/server/deck/limits.ts';
import { allowImport, previewImport, textTooLong } from '#lib/server/deck/import.ts';
import { cleanDeckInput, createDeck } from '#lib/server/deck/repo.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { Actions, PageServerLoad } from './$types';

/** Import a deck from a text list (spec fase 4 §6.3): preview first, then create. Works without JavaScript. */
export const load: PageServerLoad = ({ locals, url }) => {
	requireUser(locals, url);
	return { formats: FORMATS, max: DECK_LIMITS.decksPerUser };
};

async function read(request: Request) {
	const form = await request.formData();
	const field = (name: string) => String(form.get(name) ?? '');
	return { name: field('name'), format: field('format'), text: field('text') };
}

type Fields = Awaited<ReturnType<typeof read>>;

/** The checks shared by the two actions; the error, or the preview. */
function check(fields: Fields) {
	const clean = cleanDeckInput({ name: fields.name, format: fields.format });
	if (!clean.ok) return { error: clean.field === 'name' ? ('name' as const) : ('format' as const) };
	if (textTooLong(fields.text)) return { error: 'too-long' as const };
	const index = getIndex();
	if (!index) return { error: 'loading' as const };
	return { clean: clean.value, preview: previewImport(index, fields.text) };
}

export const actions: Actions = {
	preview: async ({ locals, url, request }) => {
		requireUser(locals, url);
		const fields = await read(request);
		const result = check(fields);
		if ('error' in result) return fail(400, { fields, error: result.error });
		const { cards: _cards, ...preview } = result.preview;
		void _cards;
		return { fields, preview };
	},
	create: async ({ locals, url, request }) => {
		const user = requireUser(locals, url);
		const fields = await read(request);
		const result = check(fields);
		if ('error' in result) return fail(400, { fields, error: result.error });
		const { cards, ...preview } = result.preview;
		if (!cards.length) return fail(400, { fields, preview, error: 'nothing' as const });
		const allowed = allowImport(user.id);
		if (!allowed.ok) return fail(429, { fields, error: 'rate-limited' as const });
		const deck = await createDeck(
			db,
			user.id,
			{ ...result.clean, name: result.clean.name! },
			cards
		);
		if (deck === 'limit') return fail(422, { fields, preview, error: 'limit' as const });
		redirect(303, `/${localeOfPath(url.pathname) ?? 'en'}/deck/${deck.id}/${deckSlug(deck.name)}`);
	}
};
