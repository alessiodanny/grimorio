import type { CompileOutput } from '../types';
import { registerOperator } from './index';
import { withOp } from './text';

/** Operatore che confronta lo stato di legalità in un formato con un insieme di stati. */
function legalityOperator(keys: string[], statuses: readonly string[]): void {
	const key = keys[0];
	registerOperator({
		keys,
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
legalityOperator(['banned'], ['banned']);
legalityOperator(['restricted'], ['restricted']);
