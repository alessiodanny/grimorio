import type { CompileOutput } from '../types.ts';
import { registerOperator } from './index.ts';
import { withOp } from './text.ts';

/** Operatore che confronta lo stato di legalità in un formato con un insieme di stati. */
function legalityOperator(
	keys: string[],
	statuses: readonly string[],
	revealsExtras?: () => boolean
): void {
	const key = keys[0];
	registerOperator({
		keys,
		revealsExtras,
		compile: (op, value): CompileOutput =>
			withOp(op, key, () => {
				const format = value.raw.toLowerCase();
				return (card) => {
					const status = Object.hasOwn(card.legalities, format)
						? card.legalities[format]
						: undefined;
					return status !== undefined && statuses.includes(status);
				};
			})
	});
}

legalityOperator(['f', 'format', 'legal'], ['legal', 'restricted']);
// Scryfall mostra con banned: anche le carte con content warning (Crusade, Jihad)
legalityOperator(['banned'], ['banned'], () => true);
legalityOperator(['restricted'], ['restricted']);
