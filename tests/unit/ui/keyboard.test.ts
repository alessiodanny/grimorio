import { describe, expect, it } from 'vitest';
import { enterOpensSelected, keyToAction, nextView } from '#lib/ui/keyboard.ts';

const key = (k: string, targetIsInput = false, modifier = false) =>
	keyToAction({ key: k, targetIsInput, modifier });

describe('keyToAction', () => {
	it('/ mette il focus sulla barra', () => {
		expect(keyToAction({ key: '/', targetIsInput: false })).toEqual({ type: 'focusSearch' });
	});

	it('j e ArrowDown scendono, k e ArrowUp salgono', () => {
		for (const k of ['j', 'ArrowDown']) expect(key(k)).toEqual({ type: 'move', delta: 1 });
		for (const k of ['k', 'ArrowUp']) expect(key(k)).toEqual({ type: 'move', delta: -1 });
	});

	it('Enter apre, v cambia vista', () => {
		expect(key('Enter')).toEqual({ type: 'open' });
		expect(key('v')).toEqual({ type: 'cycleView' });
	});

	it('? apre le scorciatoie, ma non mentre si scrive', () => {
		expect(key('?')).toEqual({ type: 'help' });
		expect(key('?', true)).toEqual({ type: 'none' });
	});

	it('le frecce laterali cambiano pagina', () => {
		expect(key('ArrowRight')).toEqual({ type: 'page', delta: 1 });
		expect(key('ArrowLeft')).toEqual({ type: 'page', delta: -1 });
	});

	it('con il focus in un input non fa nulla, tranne Esc', () => {
		for (const k of ['j', 'k', '/', 'Enter', 'v', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
			expect(key(k, true)).toEqual({ type: 'none' });
		}
		expect(key('Escape', true)).toEqual({ type: 'escape' });
	});

	it('Esc fuori da un input resta un Esc', () => {
		expect(key('Escape')).toEqual({ type: 'escape' });
	});

	it('con Ctrl/Cmd/Alt premuti non fa nulla (le scorciatoie del browser restano)', () => {
		expect(key('j', false, true)).toEqual({ type: 'none' });
		expect(key('ArrowLeft', false, true)).toEqual({ type: 'none' });
	});

	it('i tasti sconosciuti non fanno nulla', () => {
		expect(key('x')).toEqual({ type: 'none' });
		expect(key('J')).toEqual({ type: 'none' });
	});
});

describe('nextView', () => {
	it('cicla split → grid → text → split', () => {
		expect(nextView('split')).toBe('grid');
		expect(nextView('grid')).toBe('text');
		expect(nextView('text')).toBe('split');
	});
});

describe('enterOpensSelected', () => {
	it('fuori da link e pulsanti apre la carta selezionata', () => {
		expect(enterOpensSelected({ interactive: false, resultLink: false })).toBe(true);
	});

	it('su un link di risultato apre comunque la carta selezionata', () => {
		expect(enterOpensSelected({ interactive: true, resultLink: true })).toBe(true);
	});

	it('su altri link o pulsanti lascia il comportamento nativo', () => {
		expect(enterOpensSelected({ interactive: true, resultLink: false })).toBe(false);
	});
});
