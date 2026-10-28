/**
 * System prompt of the natural-language search (spec fase 3 §4), generated from the syntax guide
 * so that the guide and the prompt never drift apart. English, deterministic, cached by Anthropic:
 * its version (hash) goes with every translation.
 */
import { createHash } from 'node:crypto';
import { MODIFIER_KEYS } from '../../query/compile.ts';
import '../../query/operators/all.ts';
import { knownKeys } from '../../query/operators/index.ts';
import { KEY_VALUES } from '../../ui/suggest.ts';
import { COLOR_GROUPS, SYNTAX_OPERATORS, SYNTAX_RULES } from '../../ui/syntax.ts';
import { NL_EXAMPLES } from './examples.ts';

export interface SystemPrompt {
	text: string;
	/** First 12 hex digits of the SHA-256 of `text`. */
	version: string;
}

type Message = (inputs?: Record<string, never>, options?: { locale?: 'it' | 'en' }) => string;
const english = (message: () => string) => (message as Message)({}, { locale: 'en' });

const RULES = `You translate a user's description of Magic: The Gathering cards into ONE search query for Tapped, a
card search engine whose syntax is compatible with Scryfall's. The engine runs your query; you never list cards.

Rules:
- Answer with JSON only: {"status": "ok" | "unsupported", "query": string, "explanation": string}.
- "ok": "query" uses only the syntax below. Prefer the simplest query that matches the description.
- "unsupported" when the request cannot be expressed as a search: opinions on power or quality ("the best cards"),
  deck building or strategy advice, questions that are not about finding Magic cards. "query" is then "".
- "explanation" is ONE short sentence in the interface language given with the phrase (it = Italian, en = English):
  for "ok" what the query looks for, for "unsupported" why it cannot be a search.
- Card names: never invent them. When the whole phrase is just a card name, in any language, search it
  exactly: !"Name" (exact names match every language: !"Fulmine" finds Lightning Bolt). Otherwise a name the user
  mentions inside a longer description stays as plain words.
- Creature types (elf, ninja, dragon...) are types: t:ninja, never a keyword such as k:ninjutsu.
- Oracle text (o:) is the English rules text: translate Italian descriptions of effects into the English wording
  printed on cards (e.g. "pescare una carta" → o:"draw a card"). Use the shortest wording that every matching card
  prints (o:"treasure token", not o:"create a Treasure token"; o:dies, not o:"when ~ dies"), and do not add words the
  user did not ask for (target, each, a number).
- Cards that create tokens are found by their text (o:"soldier creature token"); t:token is the token cards themselves.
- Negate a term (-t:basic) only when the user excludes something ("non", "not", "without").
- Prices: eur and usd are Scryfall prices; cm is the lowest Cardmarket price; ct is the lowest CardTrader Near Mint
  price in the printing's language (lang:it ct<1 = Italian copies under 1 euro). "cheap" without a price means low
  mana value, not money.
- Colors: c: for the card's colors, id: for the commander color identity (a "mono green commander" is id=g).
  c:br means black AND red (at least both); "black or red" is (c:b or c:r); c=wu means exactly white and blue.`;

function syntaxGuide(): string {
	const operators = SYNTAX_OPERATORS.map((op) => {
		const keys = op.keys.length ? op.keys.map((k) => `\`${k}\``).join(', ') : '(plain word)';
		return `- ${keys}: ${english(op.meaning)} Example: ${op.example}`;
	});
	const rules = SYNTAX_RULES.map((rule) => `- ${english(rule.meaning)} Example: ${rule.example}`);
	const colors = COLOR_GROUPS.flatMap((group) => group.rows)
		.map((row) => `${row.names.join('/')}=${row.letters}`)
		.join(', ');
	const keys = [...new Set([...knownKeys(), ...MODIFIER_KEYS])]
		.filter((key) => !key.startsWith('__'))
		.sort();
	// keys sharing a list (c, color, id, identity...) on one line
	const byList = new Map<readonly string[], string[]>();
	for (const [key, list] of Object.entries(KEY_VALUES))
		byList.set(list, [...(byList.get(list) ?? []), key]);
	const values = [...byList]
		.map(([list, keys]) => `- ${keys.map((k) => `\`${k}\``).join(', ')}: ${list.join(', ')}`)
		.sort();
	return [
		'Operators:',
		...operators,
		'',
		'Combining terms:',
		...rules,
		'',
		`Color names: ${colors}`,
		'',
		`All keys: ${keys.map((k) => `\`${k}\``).join(', ')}`,
		'',
		'Accepted values:',
		...values
	].join('\n');
}

function examples(): string {
	return NL_EXAMPLES.map((e) =>
		e.status === 'ok'
			? `- [${e.lang}] "${e.phrase}" → ${e.query}`
			: `- [${e.lang}] "${e.phrase}" → unsupported`
	).join('\n');
}

let cached: SystemPrompt | undefined;

export function buildSystemPrompt(): SystemPrompt {
	if (cached) return cached;
	const text = [RULES, '', '# Syntax', '', syntaxGuide(), '', '# Examples', '', examples()].join(
		'\n'
	);
	const version = createHash('sha256').update(text).digest('hex').slice(0, 12);
	cached = { text, version };
	return cached;
}
