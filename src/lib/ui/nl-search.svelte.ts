import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import * as m from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { localized } from '#lib/ui/localized.ts';
import type { ToastStore } from './toast.svelte.ts';

export type SearchMode = 'syntax' | 'natural';

const MODE_KEY = 'tapped.searchMode';

/** La modalità scelta l'ultima volta (`localStorage` può mancare o lanciare: allora sintassi). */
export function loadMode(): SearchMode {
	try {
		return localStorage.getItem(MODE_KEY) === 'natural' ? 'natural' : 'syntax';
	} catch {
		return 'syntax';
	}
}

export function saveMode(mode: SearchMode): void {
	try {
		localStorage.setItem(MODE_KEY, mode);
	} catch {
		// preferenza non salvata: pazienza
	}
}

/** Pagina risultati di una frase tradotta: `q` decide la ricerca, `ai` porta la frase al riquadro. */
export function nlSearchPath(query: string, phrase: string): string {
	return `/search?q=${encodeURIComponent(query)}&ai=${encodeURIComponent(phrase)}`;
}

interface NlResponse {
	status: 'ok' | 'unsupported' | 'invalid' | 'limited' | 'budget' | 'disabled' | 'error';
	query?: string;
	explanation?: string;
}

/**
 * Invio di una frase in linguaggio naturale (spec fase 3 §3, §8): `POST /api/nl`, poi la pagina
 * risultati con `ok` oppure un toast. Una frase alla volta; `cancel()` annulla l'attesa.
 */
export class NlSearch {
	pending = $state(false);
	#controller: AbortController | undefined;
	#toasts: ToastStore;
	#onquery: ((query: string, phrase: string) => void) | undefined;

	/** `onquery`: chi usa la query tradotta (l'editor dei deck) invece di aprire la pagina risultati. */
	constructor(toasts: ToastStore, onquery?: (query: string, phrase: string) => void) {
		this.#toasts = toasts;
		this.#onquery = onquery;
	}

	cancel(): void {
		this.#controller?.abort();
		this.#controller = undefined;
		this.pending = false;
	}

	async submit(text: string): Promise<void> {
		const phrase = text.trim();
		if (!phrase) return;
		this.cancel();
		const controller = new AbortController();
		this.#controller = controller;
		this.pending = true;
		let response: Response;
		try {
			response = await fetch(resolve('/api/nl'), {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ text: phrase, locale: getLocale() }),
				signal: controller.signal
			});
		} catch {
			if (!controller.signal.aborted) this.#done(controller, { status: 'error' }, phrase, 0);
			return;
		}
		const body = (await response.json().catch(() => ({ status: 'error' }))) as NlResponse;
		const retryAfter = Number(response.headers.get('retry-after') ?? 0);
		if (!controller.signal.aborted) await this.#done(controller, body, phrase, retryAfter);
	}

	async #done(controller: AbortController, body: NlResponse, phrase: string, retryAfterS: number) {
		if (this.#controller !== controller) return;
		this.#controller = undefined;
		const show = (message: string, kind: 'info' | 'error' = 'info') =>
			this.#toasts.show(message, { kind });
		switch (body.status) {
			case 'ok':
				if (this.#onquery) this.#onquery(body.query ?? '', phrase);
				else await goto(resolve(localized(nlSearchPath(body.query ?? '', phrase))));
				break;
			case 'unsupported':
				show(body.explanation || m.nl_unsupported());
				break;
			case 'invalid':
				show(m.nl_invalid({ query: body.query ?? '' }), 'error');
				break;
			case 'limited':
				show(m.nl_limited({ minutes: Math.max(1, Math.ceil(retryAfterS / 60)) }));
				break;
			case 'budget':
				show(m.nl_budget());
				break;
			case 'disabled':
				show(m.nl_disabled());
				break;
			default:
				show(m.nl_error(), 'error');
		}
		this.pending = false;
	}
}
