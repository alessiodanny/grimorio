import '#lib/query/operators/all';
import { findOperator } from '#lib/query/operators';
import type { Op, Value } from '#lib/query/ast';
import type { Predicate } from '#lib/query/types';

export function word(raw: string): Value {
	return { type: 'word', raw };
}
export function compile(key: string, raw: string, op: Op = ':'): Predicate {
	const out = findOperator(key)!.compile(op, word(raw));
	if (typeof out !== 'function') throw new Error(`warning: ${out.warning.message}`);
	return out;
}
export function warning(key: string, raw: string, op: Op = ':'): string {
	const out = findOperator(key)!.compile(op, word(raw));
	if (typeof out === 'function') throw new Error('expected a warning');
	return out.warning.message;
}
