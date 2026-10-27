export type View = 'split' | 'grid' | 'text';

export const VIEWS: readonly View[] = ['split', 'grid', 'text'];

export type KeyAction =
	| { type: 'focusSearch' }
	| { type: 'move'; delta: 1 | -1 }
	| { type: 'open' }
	| { type: 'cycleView' }
	| { type: 'page'; delta: 1 | -1 }
	| { type: 'escape' }
	/** Apre l'elenco delle scorciatoie (lo gestisce il layout, su tutte le pagine). */
	| { type: 'help' }
	| { type: 'none' };

const NONE: KeyAction = { type: 'none' };

/**
 * Mappa della tastiera (specifica §8.5). Con il focus in un campo di testo non scatta nulla,
 * tranne Esc (toglie il focus); con Ctrl/Cmd/Alt premuti si lasciano le scorciatoie del browser.
 */
export function keyToAction(e: {
	key: string;
	targetIsInput: boolean;
	modifier?: boolean;
}): KeyAction {
	if (e.key === 'Escape') return { type: 'escape' };
	if (e.targetIsInput || e.modifier) return NONE;
	switch (e.key) {
		case '/':
			return { type: 'focusSearch' };
		case 'j':
		case 'ArrowDown':
			return { type: 'move', delta: 1 };
		case 'k':
		case 'ArrowUp':
			return { type: 'move', delta: -1 };
		case 'Enter':
			return { type: 'open' };
		case 'v':
			return { type: 'cycleView' };
		case 'ArrowRight':
			return { type: 'page', delta: 1 };
		case 'ArrowLeft':
			return { type: 'page', delta: -1 };
		case '?':
			return { type: 'help' };
		default:
			return NONE;
	}
}

/**
 * Invio apre la carta selezionata, tranne quando il focus è su un link o un pulsante che non è
 * un link di risultato (lì vale il comportamento nativo). Su un link di risultato apre comunque
 * la carta selezionata, non quella col focus: le due coincidono finché `move` sposta anche il focus.
 */
export function enterOpensSelected(target: { interactive: boolean; resultLink: boolean }): boolean {
	return !target.interactive || target.resultLink;
}

/** `split → grid → text → split`. */
export function nextView(view: View): View {
	return VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length];
}
