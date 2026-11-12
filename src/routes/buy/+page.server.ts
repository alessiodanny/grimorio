import { fail } from '@sveltejs/kit';
import { getLocale } from '#lib/paraglide/runtime.js';
import { db, sql } from '#lib/server/db/index.ts';
import { BUY_LIMITS, deckBuyList, runBuy, wishlistBuyList } from '#lib/server/buy/run.ts';
import type { BuyFilters, FoilFilter } from '#lib/server/buy/candidates.ts';
import { DECK_ID_RE } from '#lib/server/deck/ids.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import { affiliateParams } from '#lib/server/prices/affiliate.ts';
import { EU_COUNTRIES } from '#lib/server/prices/cardtrader-offers.ts';
import type { Actions, PageServerLoad } from './$types';
import { usage } from '#lib/server/usage/instance.ts';

/** Languages with CardTrader offers (spec fase 5 §7.2). */
const LANGS = ['en', 'it', 'de', 'fr', 'es', 'pt', 'ja', 'ko', 'ru', 'zhs', 'zht'] as const;
const COUNTRIES = [...EU_COUNTRIES].sort();
const FOILS: readonly FoilFilter[] = ['no', 'any', 'only'];

export interface BuyFields {
	text: string;
	langs: string[];
	condition: number;
	foil: FoilFilter;
	country: string;
	tracked: boolean;
	budget: string;
}

const defaults = (text = ''): BuyFields => ({
	text,
	langs: [...new Set(['en', getLocale()])],
	condition: 1,
	foil: 'no',
	country: '',
	tracked: false,
	budget: ''
});

/**
 * The purchase optimizer (spec fase 5 §7): a list, or `?deck=<id>` to start from a deck the viewer may
 * see, or `?wishlist=1` from one's own wishlist (fase 10 §8). The cart is computed by the form action
 * and never saved.
 */
export const load: PageServerLoad = async ({ url, locals, setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	const deckId = url.searchParams.get('deck');
	const index = getIndex();
	const deck =
		deckId && DECK_ID_RE.test(deckId) && index
			? await deckBuyList(db, index, deckId, locals.user?.id ?? null)
			: null;
	const wishlist =
		!deck && url.searchParams.get('wishlist') === '1' && index && locals.user
			? await wishlistBuyList(db, index, locals.user.id)
			: null;
	return {
		fields: defaults(deck?.text ?? wishlist?.text ?? ''),
		deck: deck ? { name: deck.name, missingOnly: deck.missingOnly } : null,
		wishlist: wishlist ? { count: wishlist.count } : null,
		langs: LANGS,
		countries: COUNTRIES,
		limits: { cards: BUY_LIMITS.cards, copies: BUY_LIMITS.copies }
	};
};

function read(form: FormData): BuyFields {
	const field = (name: string) => String(form.get(name) ?? '');
	const condition = Number(field('condition'));
	const foil = field('foil') as FoilFilter;
	const langs = form
		.getAll('langs')
		.map(String)
		.filter((l) => (LANGS as readonly string[]).includes(l));
	return {
		text: field('text'),
		langs: langs.length ? langs : defaults().langs,
		condition: Number.isInteger(condition) && condition >= 1 && condition <= 5 ? condition : 1,
		foil: FOILS.includes(foil) ? foil : 'no',
		country: COUNTRIES.includes(field('country')) ? field('country') : '',
		tracked: form.get('tracked') === 'on',
		budget: field('budget').trim()
	};
}

/** Euro (with a comma or a dot) → cents; anything else: no budget. */
function budgetCents(value: string): number | null {
	const euros = Number(value.replace(',', '.'));
	return value && Number.isFinite(euros) && euros > 0 ? Math.round(euros * 100) : null;
}

export const actions: Actions = {
	default: async ({ request, getClientAddress }) => {
		const fields = read(await request.formData());
		const filters: BuyFilters = {
			langs: fields.langs,
			minCondition: fields.condition,
			foil: fields.foil,
			countries: fields.country ? [fields.country] : null,
			trackedOnly: fields.tracked,
			budget: budgetCents(fields.budget)
		};
		const outcome = await runBuy(
			{
				sql,
				index: getIndex(),
				ip: getClientAddress(),
				affiliate: affiliateParams().cardtrader
			},
			fields.text,
			filters
		);
		if (outcome.status === 'ok') {
			usage.add('buy'); // fase 11
			return { fields, outcome };
		}
		const status =
			outcome.status === 'limited'
				? 429
				: outcome.status === 'loading' || outcome.status === 'no-offers'
					? 503
					: 400;
		return fail(status, { fields, outcome });
	}
};
