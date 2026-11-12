/**
 * Internal API of the deck editor (spec fase 4 §6.7), under `/api/me/`: only with a session, never
 * cached, JSON in and out. Errors are `{ error: { code, message } }`. Not a public API.
 */
import { json, type RequestEvent } from '@sveltejs/kit';
import { CONDITIONS, FINISHES, type Condition, type Finish } from '#lib/collection/types.ts';
import type { DeckCardFacts } from '#lib/deck/types.ts';
import type { SessionUser } from '../auth/session.ts';
import type { Db } from '../db/client.ts';
import type { SearchIndex } from '../index/build.ts';
import { fileTooLarge, importCollection, type ImportOutcome } from '../collection/import.ts';
import { clearCollection, ownedCounts, setItem } from '../collection/repo.ts';
import { cardFacts, parseTypeLine } from '../deck/facts.ts';
import { allowImport, previewImport, textTooLong } from '../deck/import.ts';
import { DECK_ID_RE, deckSlug } from '../deck/ids.ts';
import {
	cleanDeckInput,
	createDeck,
	deleteDeck,
	isBoard,
	isUuid,
	moveCard,
	recentDecks,
	replaceCards,
	setCard,
	setKey,
	updateDeck,
	type Deck
} from '../deck/repo.ts';
import { foilChoices, parseEuroCents, parsePercent, wishPrice } from '#lib/wishlist/rules.ts';
import { removeWish, saveWish } from '../wishlist/repo.ts';
import { deletePushSubscription, savePushSubscription } from '../alerts/repo.ts';
import type { ApiResult } from './handlers.ts';

export interface MeContext {
	db: Db;
	index: SearchIndex | null;
	user: SessionUser;
}

type Body = Record<string, unknown>;

const error = (
	status: number,
	code: string,
	message: string,
	headers?: Record<string, string>
): ApiResult => ({
	status,
	body: { error: { code, message } },
	headers
});
const NOT_FOUND = error(404, 'not_found', 'Deck non trovato');
const LOADING = error(503, 'loading', 'Dati in caricamento');
const LIMIT = error(422, 'limit', 'Limite raggiunto');

export const deckJson = (deck: Deck) => ({
	id: deck.id,
	name: deck.name,
	slug: deckSlug(deck.name),
	format: deck.format,
	description: deck.description,
	visibility: deck.visibility,
	coverOracleId: deck.coverOracleId,
	tags: deck.tags,
	updatedAt: deck.updatedAt.toISOString()
});

/** Wraps a handler: session (401), JSON body for writes (415, 400), `no-store`. */
export async function meRoute(
	event: Pick<RequestEvent, 'locals' | 'request'>,
	run: (user: SessionUser, body: Body) => Promise<ApiResult> | ApiResult
): Promise<Response> {
	const respond = ({ status, body, headers }: ApiResult) =>
		json(body ?? null, { status, headers: { ...headers, 'cache-control': 'no-store' } });
	const user = event.locals.user;
	if (!user) return respond(error(401, 'unauthorized', 'Accesso richiesto'));
	let body: Body = {};
	if (event.request.method !== 'GET' && event.request.method !== 'DELETE') {
		if (!event.request.headers.get('content-type')?.startsWith('application/json'))
			return respond(error(415, 'unsupported_media_type', 'Serve application/json'));
		const parsed = await event.request.json().catch(() => undefined);
		if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
			return respond(error(400, 'invalid', 'Corpo JSON non valido'));
		body = parsed as Body;
	}
	return respond(await run(user, body));
}

export async function createDeckApi(ctx: MeContext, body: Body): Promise<ApiResult> {
	const clean = cleanDeckInput({ format: null, ...body, name: body.name ?? '' });
	if (!clean.ok) return error(400, 'invalid', `Campo non valido: ${clean.field}`);
	const deck = await createDeck(ctx.db, ctx.user.id, { ...clean.value, name: clean.value.name! });
	if (deck === 'limit') return LIMIT;
	return { status: 201, body: { deck: deckJson(deck) } };
}

export async function updateDeckApi(ctx: MeContext, id: string, body: Body): Promise<ApiResult> {
	if (!DECK_ID_RE.test(id)) return NOT_FOUND;
	const clean = cleanDeckInput(body);
	if (!clean.ok) return error(400, 'invalid', `Campo non valido: ${clean.field}`);
	const deck = await updateDeck(ctx.db, ctx.user.id, id, clean.value);
	return deck ? { status: 200, body: { deck: deckJson(deck) } } : NOT_FOUND;
}

export async function deleteDeckApi(ctx: MeContext, id: string): Promise<ApiResult> {
	if (!DECK_ID_RE.test(id) || !(await deleteDeck(ctx.db, ctx.user.id, id))) return NOT_FOUND;
	return { status: 200, body: { ok: true } };
}

export interface RowJson {
	board: string;
	oracleId: string;
	printingId: string | null;
	cardName: string;
	quantity: number;
	isKey: boolean;
	card: DeckCardFacts | null;
}

/** `{ board, oracleId, printingId?, quantity, add? }`: sets (or with `add`, adds) the copies. */
export async function setCardApi(ctx: MeContext, id: string, body: Body): Promise<ApiResult> {
	if (!DECK_ID_RE.test(id)) return NOT_FOUND;
	if (!ctx.index) return LOADING;
	const { board, oracleId, printingId = null, quantity, add = false } = body;
	if (!isBoard(board) || !isUuid(oracleId))
		return error(400, 'invalid', 'board o oracleId non validi');
	if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < (add ? 1 : 0))
		return error(400, 'invalid', 'quantity non valida');
	const card = ctx.index.byOracleId.get(oracleId);
	if (!card) return error(400, 'invalid', 'Carta sconosciuta');
	if (
		printingId !== null &&
		!(isUuid(printingId) && card.printings.some((p) => p.id === printingId))
	)
		return error(400, 'invalid', 'Stampa non di questa carta');
	const outcome = await setCard(
		ctx.db,
		ctx.user.id,
		id,
		{ board, oracleId, printingId, cardName: card.name, quantity },
		{ add: add === true }
	);
	if (outcome.result !== 'ok') return outcome.result === 'limit' ? LIMIT : NOT_FOUND;
	const owned = (await ownedCounts(ctx.db, ctx.user.id, [oracleId])).get(oracleId) ?? 0;
	const row: RowJson = {
		board,
		oracleId,
		printingId,
		cardName: card.name,
		quantity: outcome.quantity,
		isKey: outcome.isKey,
		card: cardFacts(ctx.index, oracleId, printingId)
	};
	// the copies owned come along: the editor shows what is missing also for cards just added
	return { status: 200, body: { row, owned } };
}

/** `{ oracleId, key }`: puts or takes the star of a key card of the main deck (fase 10 §6.3). */
export async function setKeyApi(ctx: MeContext, id: string, body: Body): Promise<ApiResult> {
	if (!DECK_ID_RE.test(id)) return NOT_FOUND;
	const { oracleId, key } = body;
	if (!isUuid(oracleId) || typeof key !== 'boolean')
		return error(400, 'invalid', 'oracleId o key non validi');
	if (!ctx.index) return LOADING;
	// the trial page offers only spells: a land is never a key card
	const front = ctx.index.byOracleId.get(oracleId)?.faces[0];
	if (key && front && parseTypeLine(front.typeLine).types.includes('land'))
		return error(400, 'invalid', 'Una terra non è una carta chiave');
	const result = await setKey(ctx.db, ctx.user.id, id, oracleId, key);
	if (result === 'not-found') return NOT_FOUND;
	if (result === 'limit') return LIMIT;
	return { status: 200, body: { oracleId, key } };
}

export async function moveCardApi(ctx: MeContext, id: string, body: Body): Promise<ApiResult> {
	if (!DECK_ID_RE.test(id)) return NOT_FOUND;
	const { oracleId, from, to } = body;
	if (!isUuid(oracleId) || !isBoard(from) || !isBoard(to))
		return error(400, 'invalid', 'oracleId, from o to non validi');
	const result = await moveCard(ctx.db, ctx.user.id, id, { oracleId, from, to });
	if (result === 'not-found') return NOT_FOUND;
	if (result === 'limit') return LIMIT;
	return { status: 200, body: { ok: true } };
}

function importText(body: Body): string | ApiResult {
	if (typeof body.text !== 'string') return error(400, 'invalid', 'text mancante');
	if (textTooLong(body.text)) return error(413, 'too_large', 'Testo troppo lungo');
	return body.text;
}

const limited = (retryAfterS: number) =>
	error(429, 'rate_limited', 'Troppi import, riprova più tardi', {
		'Retry-After': String(retryAfterS)
	});

export function previewImportApi(ctx: MeContext, body: Body): ApiResult {
	if (!ctx.index) return LOADING;
	const text = importText(body);
	if (typeof text !== 'string') return text;
	const { cards: _cards, ...preview } = previewImport(ctx.index, text);
	void _cards;
	return { status: 200, body: { preview } };
}

/** Replaces the cards of a deck with a text list. */
export async function importApi(
	ctx: MeContext,
	id: string,
	body: Body,
	now: number = Date.now()
): Promise<ApiResult> {
	if (!DECK_ID_RE.test(id)) return NOT_FOUND;
	if (!ctx.index) return LOADING;
	const text = importText(body);
	if (typeof text !== 'string') return text;
	const allowed = allowImport(ctx.user.id, now);
	if (!allowed.ok) return limited(allowed.retryAfterS);
	const { cards, ...preview } = previewImport(ctx.index, text);
	const result = await replaceCards(ctx.db, ctx.user.id, id, cards);
	if (result === 'not-found') return NOT_FOUND;
	if (result === 'limit') return LIMIT;
	return { status: 200, body: { preview } };
}

export async function recentDecksApi(ctx: MeContext): Promise<ApiResult> {
	return { status: 200, body: { decks: await recentDecks(ctx.db, ctx.user.id) } };
}

// --- collection (spec fase 4 §7) ---------------------------------------------------------------

const LANG_RE = /^[a-z]{2,3}$/;

/**
 * `{ oracleId, printingId, finish, lang, condition, quantity, add? }`: sets (or with `add`, adds) the
 * copies of a row. The card comes from the index, never from the client.
 */
export async function setCollectionItemApi(ctx: MeContext, body: Body): Promise<ApiResult> {
	if (!ctx.index) return LOADING;
	const { oracleId, printingId, finish, lang, condition, quantity, add = false } = body;
	if (!isUuid(oracleId) || !isUuid(printingId))
		return error(400, 'invalid', 'oracleId o printingId non validi');
	const card = ctx.index.byOracleId.get(oracleId);
	const printing = card?.printings.find((p) => p.id === printingId);
	if (!card || !printing) return error(400, 'invalid', 'Stampa sconosciuta');
	if (!FINISHES.includes(finish as Finish) || !printing.finishes.includes(finish as Finish))
		return error(400, 'invalid', 'Finitura non disponibile per questa stampa');
	if (typeof lang !== 'string' || !LANG_RE.test(lang))
		return error(400, 'invalid', 'lang non valida');
	if (!CONDITIONS.includes(condition as Condition))
		return error(400, 'invalid', 'condition non valida');
	if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < (add ? 1 : 0))
		return error(400, 'invalid', 'quantity non valida');
	const outcome = await setItem(
		ctx.db,
		ctx.user.id,
		{
			oracleId,
			printingId,
			cardName: card.name,
			finish: finish as Finish,
			lang,
			condition: condition as Condition,
			quantity
		},
		{ add: add === true }
	);
	if (outcome.result !== 'ok') return LIMIT;
	return {
		status: 200,
		body: { item: { oracleId, printingId, finish, lang, condition, quantity: outcome.quantity } }
	};
}

export async function clearCollectionApi(ctx: MeContext): Promise<ApiResult> {
	return { status: 200, body: { removed: await clearCollection(ctx.db, ctx.user.id) } };
}

const IMPORT_HTTP: Record<ImportOutcome['status'], number> = {
	preview: 200,
	saved: 200,
	columns: 422,
	'too-large': 413,
	loading: 503,
	'rate-limited': 429,
	limit: 422,
	empty: 422
};

/** `POST /api/me/collection/import`, multipart: `file`, `mode` (`add` | `replace`), `confirm` (`1` saves). */
export async function collectionImportApi(
	event: Pick<RequestEvent, 'locals' | 'request'>,
	deps: { db: Db; index: SearchIndex | null }
): Promise<Response> {
	const headers = { 'cache-control': 'no-store' };
	const user = event.locals.user;
	if (!user)
		return json(
			{ error: { code: 'unauthorized', message: 'Accesso richiesto' } },
			{ status: 401, headers }
		);
	const length = Number(event.request.headers.get('content-length') ?? 0);
	if (fileTooLarge(length - 64 * 1024))
		return json(
			{ error: { code: 'too-large', message: 'File troppo grande' } },
			{ status: 413, headers }
		);
	const form = await event.request.formData().catch(() => null);
	const file = form?.get('file');
	if (!form || !(file instanceof File))
		return json({ error: { code: 'invalid', message: 'Serve un file' } }, { status: 400, headers });
	if (fileTooLarge(file.size))
		return json(
			{ error: { code: 'too-large', message: 'File troppo grande' } },
			{ status: 413, headers }
		);
	const outcome = await importCollection(deps.db, deps.index, user.id, await file.text(), {
		mode: form.get('mode') === 'replace' ? 'replace' : 'add',
		save: form.get('confirm') === '1'
	});
	const status = IMPORT_HTTP[outcome.status];
	return json(status === 200 ? outcome : { error: { code: outcome.status, ...outcome } }, {
		status,
		headers: {
			...headers,
			...('retryAfterS' in outcome && outcome.retryAfterS
				? { 'Retry-After': String(outcome.retryAfterS) }
				: {})
		}
	});
}

/**
 * `{ oracleId, printingId (null: any printing), foil, below, drop }`: adds a card to the wishlist,
 * or changes it (fase 10 §8). The thresholds come as typed («4,50», «20»); the CardTrader price of
 * now becomes the base of the drop.
 */
export async function saveWishApi(ctx: MeContext, body: Body): Promise<ApiResult> {
	if (!ctx.index) return LOADING;
	const { oracleId, printingId = null, foil, below = '', drop = '' } = body;
	if (
		!isUuid(oracleId) ||
		typeof foil !== 'boolean' ||
		typeof below !== 'string' ||
		typeof drop !== 'string'
	)
		return error(400, 'invalid', 'Campi non validi');
	const card = ctx.index.byOracleId.get(oracleId);
	if (!card) return error(400, 'invalid', 'Carta sconosciuta');
	if (
		printingId !== null &&
		!(isUuid(printingId) && card.printings.some((p) => p.id === printingId))
	)
		return error(400, 'invalid', 'Stampa non di questa carta');
	const finishes = foilChoices(card, printingId);
	if (!(foil ? finishes.foil : finishes.nonfoil))
		return error(400, 'invalid', 'Finitura inesistente');
	const belowCents = parseEuroCents(below);
	const dropPercent = parsePercent(drop);
	if (belowCents === 'invalid' || dropPercent === 'invalid')
		return error(400, 'invalid', 'Soglia non valida');
	const { ct } = wishPrice(card, printingId, foil);
	const saved = await saveWish(ctx.db, ctx.user.id, {
		oracleId,
		printingId,
		foil,
		cardName: card.name,
		belowCents,
		dropPercent,
		baseCents: ct === null ? null : Math.round(ct * 100)
	});
	if (saved.result === 'limit') return LIMIT;
	return { status: 200, body: { id: saved.id } };
}

/** Removes a row of the user's wishlist; `id` comes from the URL. */
export async function removeWishApi(ctx: MeContext, id: string): Promise<ApiResult> {
	if (!/^\d{1,9}$/.test(id)) return error(400, 'invalid', 'id non valido');
	if (!(await removeWish(ctx.db, ctx.user.id, Number(id))))
		return error(404, 'not_found', 'Carta non trovata nella lista');
	return { status: 200, body: { ok: true } };
}

const PUSH_LOCALES = ['it', 'en'];
/** The push services of the browsers (Chrome, Firefox, Safari, Edge): the worker posts only there. */
const PUSH_HOSTS =
	/^https:\/\/([a-z0-9-]+\.)*(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)\//;

/**
 * `{ endpoint, keys: { p256dh, auth }, locale }`: this device receives push (fase 10 §7.2), in the
 * language of the page that turned it on.
 */
export async function savePushApi(ctx: MeContext, body: Body): Promise<ApiResult> {
	const { endpoint, keys, locale } = body;
	const { p256dh, auth } = (keys ?? {}) as Record<string, unknown>;
	const short = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 200;
	if (
		typeof endpoint !== 'string' ||
		!PUSH_HOSTS.test(endpoint) ||
		endpoint.length > 2000 ||
		!short(p256dh) ||
		!short(auth) ||
		!PUSH_LOCALES.includes(locale as string)
	)
		return error(400, 'invalid', 'Iscrizione push non valida');
	await savePushSubscription(ctx.db, ctx.user.id, {
		endpoint,
		p256dh: p256dh as string,
		auth: auth as string,
		locale: locale as string
	});
	return { status: 200, body: { ok: true } };
}

/** This device no longer receives push; `endpoint` comes from the query string. */
export async function deletePushApi(ctx: MeContext, endpoint: string): Promise<ApiResult> {
	if (!(await deletePushSubscription(ctx.db, ctx.user.id, endpoint)))
		return error(404, 'not_found', 'Dispositivo non trovato');
	return { status: 200, body: { ok: true } };
}
