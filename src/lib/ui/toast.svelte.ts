import { getContext, setContext } from 'svelte';

export interface Toast {
	id: number;
	message: string;
	kind: 'info' | 'error';
	timeoutMs: number;
}

const DEFAULT_TIMEOUT_MS = 8000;

/**
 * Avvisi brevi (spec fase 3 §8): uno in vista alla volta, gli altri in coda; ciascuno sparisce da
 * solo dopo `timeoutMs`. Un messaggio uguale a quello in vista o in coda non si ripete.
 */
export class ToastStore {
	#queue = $state<Toast[]>([]);
	#nextId = 1;
	#timer: ReturnType<typeof setTimeout> | undefined;

	get current(): Toast | null {
		return this.#queue[0] ?? null;
	}

	show(message: string, opts: { kind?: Toast['kind']; timeoutMs?: number } = {}): void {
		if (this.#queue.some((t) => t.message === message)) return;
		this.#queue.push({
			id: this.#nextId++,
			message,
			kind: opts.kind ?? 'info',
			timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
		});
		if (this.#queue.length === 1) this.#arm();
	}

	dismiss(id: number): void {
		const index = this.#queue.findIndex((t) => t.id === id);
		if (index === -1) return;
		this.#queue.splice(index, 1);
		if (index === 0) this.#arm();
	}

	#arm(): void {
		clearTimeout(this.#timer);
		const first = this.#queue[0];
		if (first) this.#timer = setTimeout(() => this.dismiss(first.id), first.timeoutMs);
	}
}

const CONTEXT_KEY = Symbol('toasts');

/** Da chiamare una volta nel layout radice (un'istanza per richiesta, mai a livello di modulo). */
export function provideToasts(): ToastStore {
	return setContext(CONTEXT_KEY, new ToastStore());
}

/** Dalle pagine e dai componenti: `useToasts().show('…')`. */
export function useToasts(): ToastStore {
	return getContext<ToastStore>(CONTEXT_KEY);
}
