import type { LegalityProblem } from '#lib/deck/legality.ts';
import * as m from '#lib/paraglide/messages.js';

const list = (names: string[]) => names.join(', ');

/** A legality problem (spec fase 4 §6.5) as a sentence, in the page language unless told otherwise. */
export function legalityMessage(p: LegalityProblem, locale?: 'it' | 'en'): string {
	const o = locale ? { locale } : {};
	switch (p.code) {
		case 'card-banned':
			return m.legality_card_banned({ name: p.name }, o);
		case 'card-not-legal':
			return m.legality_card_not_legal({ name: p.name }, o);
		case 'restricted-copies':
			return m.legality_restricted_copies({ name: p.name, count: p.count }, o);
		case 'too-many-copies':
			return m.legality_too_many_copies({ name: p.name, count: p.count, max: p.max }, o);
		case 'main-size':
			return p.exact !== undefined
				? m.legality_main_size_exact({ count: p.count, exact: p.exact }, o)
				: m.legality_main_size_min({ count: p.count, min: p.min ?? 0 }, o);
		case 'side-size':
			return p.max === 0
				? m.legality_side_none({ count: p.count }, o)
				: m.legality_side_size({ count: p.count, max: p.max }, o);
		case 'commander-count':
			return m.legality_commander_count({}, o);
		case 'commander-not-eligible':
			return m.legality_commander_not_eligible({ names: list(p.names) }, o);
		case 'commander-pairing':
			return m.legality_commander_pairing({ names: list(p.names) }, o);
		case 'outside-identity':
			return m.legality_outside_identity({ name: p.name }, o);
		case 'unknown-card':
			return m.legality_unknown_card({ name: p.name }, o);
	}
}
