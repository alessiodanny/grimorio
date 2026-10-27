import { describe, expect, it } from 'vitest';
import { buildPreview, PREVIEW_FORMATS } from '#lib/server/pages/preview.ts';
import { buildMiniIndex } from './mini-index.ts';

const index = buildMiniIndex();
const card = index.cards.find((c) => c.localized.some((l) => l.text))!;

describe('buildPreview', () => {
	it('dà il testo oracle di ogni faccia', () => {
		const preview = buildPreview(card, 'en');
		expect(preview.faces.length).toBe(card.faces.length);
		expect(preview.faces[0]).toEqual({
			name: card.faces[0].name,
			typeLine: card.faces[0].typeLine,
			text: card.faces[0].text
		});
		expect(preview.printed).toBeNull();
	});

	it('con lingua non inglese aggiunge il testo stampato localizzato', () => {
		const loc = card.localized.find((l) => l.text)!;
		const preview = buildPreview(card, loc.lang);
		expect(preview.printed).toEqual({
			lang: loc.lang,
			name: loc.name,
			typeLine: loc.typeLine,
			text: loc.text
		});
	});

	it('lingua senza voce localizzata: nessun testo stampato', () => {
		expect(buildPreview(card, 'xx').printed).toBeNull();
	});

	it('legalità: solo i sette formati principali, nell’ordine fisso', () => {
		const preview = buildPreview(card, 'en');
		expect(preview.legalities.map((l) => l.format)).toEqual([...PREVIEW_FORMATS]);
		expect(PREVIEW_FORMATS).toEqual([
			'standard',
			'pioneer',
			'modern',
			'legacy',
			'vintage',
			'commander',
			'pauper'
		]);
		for (const l of preview.legalities) {
			expect(['legal', 'not_legal', 'restricted', 'banned']).toContain(l.status);
		}
	});

	it('un formato mancante vale not_legal', () => {
		const bare = { ...card, legalities: {} };
		expect(buildPreview(bare, 'en').legalities.every((l) => l.status === 'not_legal')).toBe(true);
	});
});
