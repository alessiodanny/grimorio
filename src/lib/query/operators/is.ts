import type { CompileOutput, IndexedCard } from '../types.ts';
import { diagnostic } from '../diagnostics.ts';
import { registerOperator } from './index.ts';
import { withOp } from './text.ts';

const DFC_LAYOUTS = new Set(['transform', 'modal_dfc', 'meld', 'flip']);

const isPermanentType = (typeNorm: string) =>
	!typeNorm.includes('instant') && !typeNorm.includes('sorcery');

/**
 * Come Scryfall: creatura leggendaria, Veicolo o Astronave leggendari con forza, o testo
 * "can be your commander"; mai se bandita in commander.
 */
function canBeCommander(card: IndexedCard): boolean {
	if (card.legalities.commander === 'banned') return false;
	const type = card.typeNorm;
	if (type.includes('legendary')) {
		if (type.includes('creature')) return true;
		if ((type.includes('vehicle') || type.includes('spacecraft')) && card.power !== null)
			return true;
	}
	return card.textNorm.includes('can be your commander');
}

const CHECKS: Record<string, (card: IndexedCard) => boolean> = {
	commander: canBeCommander,
	reserved: (card) => card.reserved,
	dfc: (card) => DFC_LAYOUTS.has(card.layout),
	mdfc: (card) => card.layout === 'modal_dfc',
	split: (card) => card.layout === 'split',
	adventure: (card) => card.layout === 'adventure',
	// basta una faccia permanente (Jwari Disruption // Jwari Ruins, Hypnotic Sprite)
	permanent: (card) => card.faces.some((face) => isPermanentType(face.typeNorm)),
	// Contraption e Attraction non si lanciano
	spell: (card) =>
		!card.typeNorm.includes('land') &&
		!card.typeNorm.includes('contraption') &&
		!card.typeNorm.includes('attraction'),
	// la faccia frontale: Merfolk Secretkeeper // Venture Deeper sì, Ecstatic Awakener no
	vanilla: (card) => card.faces[0].typeNorm.includes('creature') && card.faces[0].textNorm === ''
};

/** I valori noti di `is:`. */
export const IS_VALUES: readonly string[] = Object.keys(CHECKS);

registerOperator({
	keys: ['is'],
	compile: (op, value): CompileOutput =>
		withOp(op, 'is', () => {
			const name = value.raw.toLowerCase();
			if (!Object.hasOwn(CHECKS, name))
				return { warning: diagnostic('unknown_is_value', { value: value.raw }) };
			return CHECKS[name];
		})
});
