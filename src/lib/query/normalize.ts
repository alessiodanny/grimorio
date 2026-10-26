const CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const MARKS_RE = /\p{M}/gu;

/** True se il testo contiene almeno un carattere Han, Hiragana, Katakana o Hangul. */
export function isCJK(text: string): boolean {
	return CJK_RE.test(text);
}

/**
 * Normalizza un testo (nome carta, oracle text, query utente) per il confronto.
 * Dati e query devono passare dalla stessa funzione.
 */
export function normalize(text: string): string {
	if (isCJK(text)) return text.normalize('NFKC').toLowerCase();
	return text
		.normalize('NFKD')
		.replace(MARKS_RE, '')
		.replace(/[æÆ]/g, 'ae')
		.replace(/[œŒ]/g, 'oe')
		.replace(/[ß]/g, 'ss')
		.replace(/[’‘ʼ]/g, "'")
		.toLowerCase();
}
