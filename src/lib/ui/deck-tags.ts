import type { DeckTag } from '#lib/deck/tags.ts';
import * as m from '#lib/paraglide/messages.js';

/** The name of a strategy tag in the page language (spec fase 12 §2). */
export const DECK_TAG_LABELS: Record<DeckTag, () => string> = {
	aggro: m.deck_tag_aggro,
	midrange: m.deck_tag_midrange,
	control: m.deck_tag_control,
	combo: m.deck_tag_combo,
	tempo: m.deck_tag_tempo,
	ramp: m.deck_tag_ramp,
	tribal: m.deck_tag_tribal,
	tokens: m.deck_tag_tokens,
	aristocrats: m.deck_tag_aristocrats,
	voltron: m.deck_tag_voltron,
	spellslinger: m.deck_tag_spellslinger,
	reanimator: m.deck_tag_reanimator,
	burn: m.deck_tag_burn,
	mill: m.deck_tag_mill,
	stax: m.deck_tag_stax,
	budget: m.deck_tag_budget
};
