import type { CompileOutput, IndexedCard } from '../types';
import { registerOperator } from './index';
import { withOp } from './text';

const DFC_LAYOUTS = new Set(['transform', 'modal_dfc', 'meld', 'flip']);

const CHECKS: Record<string, (card: IndexedCard) => boolean> = {
	commander: (card) =>
		(card.typeNorm.includes('legendary') && card.typeNorm.includes('creature')) ||
		card.textNorm.includes('can be your commander'),
	reserved: (card) => card.reserved,
	dfc: (card) => DFC_LAYOUTS.has(card.layout),
	mdfc: (card) => card.layout === 'modal_dfc',
	split: (card) => card.layout === 'split',
	adventure: (card) => card.layout === 'adventure',
	permanent: (card) => !card.typeNorm.includes('instant') && !card.typeNorm.includes('sorcery'),
	spell: (card) => !card.typeNorm.includes('land'),
	// basta una faccia creatura senza testo (Merfolk Secretkeeper // Venture Deeper)
	vanilla: (card) =>
		card.faces.some((face) => face.typeNorm.includes('creature') && face.textNorm === '')
};

registerOperator({
	keys: ['is'],
	compile: (op, value): CompileOutput =>
		withOp(op, 'is', () => {
			const name = value.raw.toLowerCase();
			if (!Object.hasOwn(CHECKS, name))
				return { warning: `Valore sconosciuto per is: "${value.raw}"` };
			return CHECKS[name];
		})
});
