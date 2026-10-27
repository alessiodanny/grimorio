import { getContext, setContext } from 'svelte';
import type { AccentKey } from './accent.ts';

/** Accento corrente del sito: lo legge il layout, lo scrive la pagina di ricerca. */
export class AccentStore {
	key = $state<AccentKey>('neutral');
}

const CONTEXT_KEY = Symbol('accent');

/** Da chiamare una volta nel layout radice (un'istanza per richiesta, mai a livello di modulo). */
export function provideAccent(): AccentStore {
	return setContext(CONTEXT_KEY, new AccentStore());
}

/** Dalle pagine: `useAccent().key = accentFor(ast)`. */
export function useAccent(): AccentStore {
	return getContext<AccentStore>(CONTEXT_KEY);
}
