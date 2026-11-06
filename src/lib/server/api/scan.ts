/**
 * The card scan's internal API (spec fase 10 parte H), under `/api/me/scan`: the photo, a typed name,
 * the printings of a card, and the confirmation of the burst towards the collection or a deck.
 */
import { json, type RequestEvent } from '@sveltejs/kit';
import { CONDITIONS, FINISHES, type Condition, type Finish } from '#lib/collection/types.ts';
import { SCAN_LIMITS } from '#lib/scan/limits.ts';
import type { ConfirmRow } from '#lib/scan/types.ts';
import { importItems } from '../collection/repo.ts';
import { DECK_ID_RE } from '../deck/ids.ts';
import { addToMain, isUuid } from '../deck/repo.ts';
import type { SearchIndex } from '../index/build.ts';
import { jpegSize } from '../scan/jpeg.ts';
import { matchName, printingsOf } from '../scan/match.ts';
import type { ScanOutcome, createScanService } from '../scan/service.ts';
import type { ApiResult } from './handlers.ts';
import type { MeContext } from './me.ts';

type ScanService = ReturnType<typeof createScanService>;
type Body = Record<string, unknown>;

const LANG_RE = /^[a-z]{2,3}$/;
const HEADERS = { 'cache-control': 'no-store' };
const error = (status: number, code: string, message: string, extra: object = {}): ApiResult => ({
	status,
	body: { error: { code, message, ...extra } }
});
const LOADING = error(503, 'loading', 'Dati in caricamento');

const OUTCOME_HTTP: Record<
	Exclude<ScanOutcome['status'], 'recognized' | 'uncertain' | 'unrecognized'>,
	[number, string]
> = {
	disabled: [503, 'Scansione non disponibile'],
	loading: [503, 'Dati in caricamento'],
	budget: [503, 'Limite di spesa di oggi raggiunto'],
	limited: [429, 'Limite di foto di oggi raggiunto'],
	error: [502, 'Lettura non riuscita']
};

/** `POST /api/me/scan`, multipart `photo`: a JPEG checked before it costs anything. */
export async function scanPhotoApi(
	event: Pick<RequestEvent, 'locals' | 'request'>,
	service: ScanService | null
): Promise<Response> {
	const respond = ({ status, body }: ApiResult) => json(body, { status, headers: HEADERS });
	const user = event.locals.user;
	if (!user) return respond(error(401, 'unauthorized', 'Accesso richiesto'));
	if (!service) return respond(error(503, 'disabled', OUTCOME_HTTP.disabled[1]));
	const tooLarge = error(413, 'too-large', 'Foto troppo grande');
	const length = Number(event.request.headers.get('content-length') ?? 0);
	if (length > SCAN_LIMITS.photoBytes + 64 * 1024) return respond(tooLarge);
	const form = await event.request.formData().catch(() => null);
	const file = form?.get('photo');
	const invalid = error(400, 'invalid', 'Serve una foto JPEG');
	if (!(file instanceof File)) return respond(invalid);
	if (file.size > SCAN_LIMITS.photoBytes) return respond(tooLarge);
	if (file.type !== 'image/jpeg') return respond(invalid);
	const photo = new Uint8Array(await file.arrayBuffer());
	const size = jpegSize(photo);
	if (!size || Math.min(size.width, size.height) < SCAN_LIMITS.minSide) return respond(invalid);

	const outcome = await service.scan(user.id, photo);
	if (
		outcome.status === 'recognized' ||
		outcome.status === 'uncertain' ||
		outcome.status === 'unrecognized'
	)
		return respond({ status: 200, body: outcome });
	const [status, message] = OUTCOME_HTTP[outcome.status];
	return respond(error(status, outcome.status, message));
}

const langOf = (params: URLSearchParams) => {
	const lang = params.get('lang') ?? '';
	return LANG_RE.test(lang) ? lang : 'en';
};

/** `GET /api/me/scan/lookup?name=&lang=`: a name typed in an unrecognized row; no photo, no cost. */
export function scanLookupApi(index: SearchIndex | null, params: URLSearchParams): ApiResult {
	const name = (params.get('name') ?? '').trim();
	if (name.length < 1 || name.length > 100) return error(400, 'invalid', 'Nome non valido');
	if (!index) return LOADING;
	return { status: 200, body: matchName(index, name, langOf(params)) };
}

/** `GET /api/me/scan/printings?oracleId=&lang=`: every printing of a card, for «Altra stampa». */
export function scanPrintingsApi(index: SearchIndex | null, params: URLSearchParams): ApiResult {
	if (!index) return LOADING;
	const oracleId = params.get('oracleId');
	if (!oracleId || !index.byOracleId.has(oracleId))
		return error(404, 'not_found', 'Carta sconosciuta');
	return { status: 200, body: { candidates: printingsOf(index, oracleId, langOf(params)) } };
}

/** The rows of a confirmation, checked against the index; the index of the first bad row otherwise. */
function cleanRows(
	index: SearchIndex,
	raw: unknown
): { rows: (ConfirmRow & { cardName: string })[] } | { bad: number } {
	if (!Array.isArray(raw) || raw.length < 1 || raw.length > SCAN_LIMITS.confirmRows)
		return { bad: -1 };
	const rows: (ConfirmRow & { cardName: string })[] = [];
	for (const [i, value] of raw.entries()) {
		const r = (typeof value === 'object' && value !== null ? value : {}) as Body;
		const { oracleId, printingId, finish, lang, condition, quantity } = r;
		const card = isUuid(oracleId) ? index.byOracleId.get(oracleId) : undefined;
		const printing = isUuid(printingId)
			? card?.printings.find((p) => p.id === printingId)
			: undefined;
		const ok =
			card &&
			printing &&
			FINISHES.includes(finish as Finish) &&
			printing.finishes.includes(finish as Finish) &&
			typeof lang === 'string' &&
			LANG_RE.test(lang) &&
			CONDITIONS.includes(condition as Condition) &&
			typeof quantity === 'number' &&
			Number.isInteger(quantity) &&
			quantity >= 1 &&
			quantity <= 9999;
		if (!ok) return { bad: i };
		rows.push({
			oracleId: card.oracleId,
			printingId: printing.id,
			cardName: card.name,
			finish: finish as Finish,
			lang,
			condition: condition as Condition,
			quantity
		});
	}
	return { rows };
}

/**
 * `POST /api/me/scan/confirm` `{ target, deckId?, alsoCollection?, rows }`: the burst to the collection,
 * or to the main deck (and, with `alsoCollection`, to the collection too). The deck goes first: over
 * its limits nothing is saved anywhere.
 */
export async function scanConfirmApi(ctx: MeContext, body: Body): Promise<ApiResult> {
	if (!ctx.index) return LOADING;
	const { target, deckId, alsoCollection = false, rows: raw } = body;
	if (target !== 'collection' && target !== 'deck')
		return error(400, 'invalid', 'target non valido');
	if (target === 'deck' && (typeof deckId !== 'string' || !DECK_ID_RE.test(deckId)))
		return error(400, 'invalid', 'deckId non valido');
	const clean = cleanRows(ctx.index, raw);
	if ('bad' in clean)
		return clean.bad < 0
			? error(400, 'invalid', 'Righe non valide')
			: error(400, 'invalid', 'Riga non valida', { row: clean.bad });
	const items = clean.rows.map((r, line) => ({ ...r, line }));

	let deck: 'ok' | null = null;
	if (target === 'deck') {
		const added = await addToMain(
			ctx.db,
			ctx.user.id,
			deckId as string,
			clean.rows.map((r) => ({
				oracleId: r.oracleId,
				printingId: r.printingId,
				cardName: r.cardName,
				quantity: r.quantity
			}))
		);
		if (added === 'not-found') return error(404, 'not_found', 'Deck non trovato');
		if (added === 'limit') return error(422, 'limit', 'Limite raggiunto');
		deck = 'ok';
	}
	const collection =
		target === 'collection' || alsoCollection === true
			? await importItems(ctx.db, ctx.user.id, items, 'add')
			: null;
	if (target === 'collection' && collection === 'limit')
		return error(422, 'limit', 'Limite raggiunto');
	return { status: 200, body: { deck, collection } };
}
