/**
 * State of the deck editor (spec fase 4 §6.2): every change shows at once and is saved right away
 * through the internal API. If saving fails, the card goes back to how it was and the page says so.
 * Changes to the same card run one after the other, in the order of the clicks.
 */
import { checkLegality, type LegalityResult } from '#lib/deck/legality.ts';
import { missingCards, type Missing } from '#lib/deck/missing.ts';
import { deckStats, type DeckStats } from '#lib/deck/stats.ts';
import type { Board, DeckCardFacts, DeckEntry } from '#lib/deck/types.ts';
import type { DeckTag } from '#lib/deck/tags.ts';

export interface EditorRow extends DeckEntry {
	oracleId: string;
	printingId: string | null;
	/** Added a moment ago: the server has not sent its facts yet. */
	pending?: boolean;
	/** Key card of the trial hand (fase 10 §6.3): main deck only. */
	isKey?: boolean;
}

export interface DeckFields {
	name: string;
	format: string | null;
	description: string;
	visibility: 'private' | 'public';
	/** Fase 12. */
	tags: DeckTag[];
}

export type EditorError = 'limit' | 'not-found' | 'invalid' | 'network';

interface RowJson {
	board: Board;
	oracleId: string;
	printingId: string | null;
	cardName: string;
	quantity: number;
	isKey?: boolean;
	card: DeckCardFacts | null;
}

const MAX_COPIES = 250;

export class DeckEditor {
	rows = $state<EditorRow[]>([]);
	fields = $state<DeckFields>({
		name: '',
		format: null,
		description: '',
		visibility: 'private',
		tags: []
	});
	/** Requests still running (the page can say "Saving…"). */
	saving = $state(0);
	/** Copies owned per card (spec fase 4 §7.4); the server sends them for the cards added, too. */
	owned = $state<Record<string, number>>({});

	readonly stats: DeckStats = $derived(deckStats(this.rows.filter((r) => !r.pending)));
	readonly missing: Missing = $derived(
		missingCards(
			this.rows.filter((r) => !r.pending),
			this.owned
		)
	);
	readonly legality: LegalityResult = $derived(
		checkLegality(
			this.fields.format,
			this.rows.filter((r) => !r.pending)
		)
	);

	#base: string;
	#fetch: typeof fetch;
	#onerror: (error: EditorError) => void;
	// bookkeeping of the requests, not state the page shows
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	#queues = new Map<string, Promise<unknown>>();
	// changes of each card not answered yet, the queued ones too
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	#waiting = new Map<string, number>();

	/** `base`: the URL of the deck in the API (`/api/me/decks/<id>`). */
	constructor(
		init: { fields: DeckFields; rows: EditorRow[]; owned?: Record<string, number> },
		deps: { base: string; fetch?: typeof fetch; onerror: (error: EditorError) => void }
	) {
		this.fields = init.fields;
		this.rows = init.rows;
		this.owned = init.owned ?? {};
		this.#base = deps.base;
		this.#fetch = deps.fetch ?? ((...args) => fetch(...args));
		this.#onerror = deps.onerror;
	}

	row(board: Board, oracleId: string): EditorRow | undefined {
		return this.rows.find((r) => r.board === board && r.oracleId === oracleId);
	}

	/** Runs `task` after the earlier changes of the same card. */
	#enqueue(oracleId: string, task: () => Promise<void>): Promise<void> {
		const previous = this.#queues.get(oracleId) ?? Promise.resolve();
		const next = previous.then(task, task);
		this.#queues.set(oracleId, next);
		void next.finally(() => {
			if (this.#queues.get(oracleId) === next) this.#queues.delete(oracleId);
		});
		return next;
	}

	/**
	 * Applies `change` to the rows of one card now, then sends `request`. On failure the rows of that card
	 * go back to how they were; with an answer, `apply` puts the server's row in place. `latest` is false
	 * while later changes of the card wait their turn: the rows already show them.
	 */
	#change(
		oracleId: string,
		change: () => void,
		request: () => Promise<Response>,
		apply?: (body: unknown, latest: boolean) => void
	): Promise<void> {
		// plain copies (not `$state.snapshot`, which returns the same objects outside the browser)
		const before = this.rows.filter((r) => r.oracleId === oracleId).map((r) => ({ ...r }));
		change();
		// counted from the click, not from when the request leaves the queue: "Saved" must not show
		// while changes are still waiting their turn
		this.saving++;
		this.#waiting.set(oracleId, (this.#waiting.get(oracleId) ?? 0) + 1);
		return this.#enqueue(oracleId, async () => {
			try {
				let response: Response;
				try {
					response = await request();
				} catch {
					return this.#rollback(oracleId, before, 'network');
				}
				const body = await response.json().catch(() => null);
				if (!response.ok) {
					const code = (body as { error?: { code?: string } } | null)?.error?.code;
					return this.#rollback(
						oracleId,
						before,
						code === 'limit' ? 'limit' : code === 'not_found' ? 'not-found' : 'invalid'
					);
				}
				apply?.(body, this.#waiting.get(oracleId) === 1);
			} finally {
				this.saving--;
				const left = this.#waiting.get(oracleId)! - 1;
				if (left) this.#waiting.set(oracleId, left);
				else this.#waiting.delete(oracleId);
			}
		});
	}

	#rollback(oracleId: string, before: EditorRow[], error: EditorError) {
		this.rows = [...this.rows.filter((r) => r.oracleId !== oracleId), ...before];
		this.#onerror(error);
	}

	/** Puts the server's version of a row in place (or removes it at 0 copies). */
	#put(row: RowJson) {
		const others = this.rows.filter((r) => !(r.board === row.board && r.oracleId === row.oracleId));
		this.rows =
			row.quantity > 0
				? [
						...others,
						{
							board: row.board,
							oracleId: row.oracleId,
							printingId: row.printingId,
							cardName: row.cardName,
							quantity: row.quantity,
							isKey: row.isKey ?? false,
							card: row.card
						}
					]
				: others;
	}

	/**
	 * The server's row, and the copies owned of that card when it says. Not the `latest` answer: copies
	 * and board stay as the later clicks left them, and only the rows still waiting for the facts of the
	 * card get them (a "+" reads the copies shown, an older answer would make it lose a copy).
	 */
	#apply(body: unknown, latest: boolean) {
		const { row, owned } = body as { row: RowJson; owned?: number };
		if (latest) this.#put(row);
		else
			for (const r of this.rows)
				if (r.oracleId === row.oracleId && r.pending) {
					r.card = row.card;
					delete r.pending;
				}
		if (typeof owned === 'number') this.owned = { ...this.owned, [row.oracleId]: owned };
	}

	#send(path: string, method: string, body: unknown): Promise<Response> {
		return this.#fetch(`${this.#base}${path}`, {
			method,
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});
	}

	/** Copies of a card in a board; 0 removes it. */
	setQuantity(board: Board, oracleId: string, quantity: number): Promise<void> {
		const row = this.row(board, oracleId);
		if (!row) return Promise.resolve();
		const target = Math.max(0, Math.min(MAX_COPIES, Math.floor(quantity)));
		return this.#change(
			oracleId,
			() => {
				if (target === 0) this.rows = this.rows.filter((r) => r !== row);
				else row.quantity = target;
			},
			() =>
				this.#send('/cards', 'PUT', {
					board,
					oracleId,
					printingId: row.printingId,
					quantity: target
				}),
			(body, latest) => this.#apply(body, latest)
		);
	}

	/** Adds copies of a card (from the search), with its printing when known. */
	add(
		card: { oracleId: string; name: string; printingId?: string | null },
		board: Board = 'main',
		copies = 1
	): Promise<void> {
		const existing = this.row(board, card.oracleId);
		return this.#change(
			card.oracleId,
			() => {
				if (existing) existing.quantity = Math.min(MAX_COPIES, existing.quantity + copies);
				else
					this.rows.push({
						board,
						oracleId: card.oracleId,
						printingId: card.printingId ?? null,
						cardName: card.name,
						quantity: copies,
						card: null,
						pending: true
					});
			},
			() =>
				this.#send('/cards', 'PUT', {
					board,
					oracleId: card.oracleId,
					printingId: card.printingId ?? null,
					quantity: copies,
					add: true
				}),
			(body, latest) => this.#apply(body, latest)
		);
	}

	/** Moves a card to another board, adding to the copies already there. */
	move(oracleId: string, from: Board, to: Board): Promise<void> {
		const row = this.row(from, oracleId);
		if (!row || from === to) return Promise.resolve();
		return this.#change(
			oracleId,
			() => {
				const target = this.row(to, oracleId);
				if (target) {
					target.quantity += row.quantity;
					target.printingId ??= row.printingId;
					this.rows = this.rows.filter((r) => r !== row);
				} else {
					row.board = to;
					// only the main deck has key cards: the server takes the star away too
					if (to !== 'main') row.isKey = false;
				}
			},
			() => this.#send('/cards/move', 'POST', { oracleId, from, to })
		);
	}

	/** The star of a key card of the main deck; refused (at most 5), it goes back. */
	setKey(oracleId: string, key: boolean): Promise<void> {
		const row = this.row('main', oracleId);
		if (!row) return Promise.resolve();
		return this.#change(
			oracleId,
			() => {
				row.isKey = key;
			},
			() => this.#send('/key', 'PUT', { oracleId, key })
		);
	}

	/** The printing of a row (price and image follow). */
	setPrinting(board: Board, oracleId: string, printingId: string | null): Promise<void> {
		const row = this.row(board, oracleId);
		if (!row) return Promise.resolve();
		return this.#change(
			oracleId,
			() => {
				row.printingId = printingId;
			},
			() => this.#send('/cards', 'PUT', { board, oracleId, printingId, quantity: row.quantity }),
			(body, latest) => this.#apply(body, latest)
		);
	}

	/** Saves some fields of the deck; on failure they go back. */
	async saveFields(patch: Partial<DeckFields>): Promise<boolean> {
		const before = { ...this.fields };
		Object.assign(this.fields, patch);
		this.saving++;
		try {
			const response = await this.#send('', 'PATCH', patch);
			if (response.ok) return true;
		} catch {
			// network: same as a refusal
		} finally {
			this.saving--;
		}
		this.fields = before;
		this.#onerror('invalid');
		return false;
	}
}
