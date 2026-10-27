import { describe, expect, it } from 'vitest';
import { AccentStore } from '#lib/ui/accent-store.svelte.ts';

describe('AccentStore', () => {
	it('parte dal neutro e tiene l’accento scritto dalla pagina', () => {
		const store = new AccentStore();
		expect(store.key).toBe('neutral');
		store.key = 'ur';
		expect(store.key).toBe('ur');
	});

	it('ogni istanza è indipendente (niente stato condiviso tra richieste)', () => {
		const a = new AccentStore();
		const b = new AccentStore();
		a.key = 'gold';
		expect(b.key).toBe('neutral');
	});
});
