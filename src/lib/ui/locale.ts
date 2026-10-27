export type SiteLocale = 'it' | 'en';

const SUPPORTED: readonly string[] = ['it', 'en'];

/**
 * Sceglie la lingua del sito da un header `Accept-Language`: la prima lingua supportata
 * per `q` decrescente (a parità, nell'ordine dell'header); predefinita `en`.
 */
export function pickLocale(acceptLanguage: string | null): SiteLocale {
	if (!acceptLanguage) return 'en';
	let best: { locale: SiteLocale; q: number } | null = null;
	for (const part of acceptLanguage.split(',')) {
		const [tag, ...params] = part.split(';').map((s) => s.trim().toLowerCase());
		const primary = tag?.split('-')[0];
		if (!primary || !SUPPORTED.includes(primary)) continue;
		let q = 1;
		for (const param of params) {
			if (param.startsWith('q=')) q = Number(param.slice(2));
		}
		if (!(q > 0)) continue; // q=0 (non accettabile) e valori non numerici
		if (!best || q > best.q) best = { locale: primary as SiteLocale, q };
	}
	return best?.locale ?? 'en';
}
