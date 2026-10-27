/**
 * Errori di sintassi e avvisi del compilatore: un `code` stabile con i suoi `params`, che l'interfaccia
 * traduce (messaggi `query_<code>`), più `message`, il testo italiano per chi legge l'API JSON.
 */
type ParamsByCode = {
	unclosed_string: Record<string, never>;
	unclosed_regex: Record<string, never>;
	unclosed_paren: Record<string, never>;
	extra_paren: Record<string, never>;
	missing_negated_term: Record<string, never>;
	missing_value: Record<string, never>;
	missing_exact_name: Record<string, never>;
	missing_expression: Record<string, never>;
	invalid_expression: Record<string, never>;
	too_deep: Record<string, never>;
	empty_value: Record<string, never>;
	unknown_key: { key: string };
	unknown_key_suggestion: { key: string; suggestion: string };
	invalid_operator: { key: string };
	invalid_value: { key: string; value: string };
	invalid_order: { value: string; values: string };
	invalid_dir: { value: string; values: string };
	invalid_unique: { value: string; values: string };
	invalid_include: { value: string; values: string };
	unknown_is_value: { value: string };
	regex_not_supported: { key: string };
	regex_too_long: { max: string };
	invalid_regex: Record<string, never>;
};

export type DiagnosticCode = keyof ParamsByCode;
export type DiagnosticParams<C extends DiagnosticCode> = ParamsByCode[C];

export type Diagnostic = {
	[C in DiagnosticCode]: { code: C; params: ParamsByCode[C]; message: string };
}[DiagnosticCode];

const ITALIAN: { [C in DiagnosticCode]: (p: ParamsByCode[C]) => string } = {
	unclosed_string: () => 'Stringa non chiusa',
	unclosed_regex: () => 'Regex non chiusa',
	unclosed_paren: () => 'Parentesi non chiusa',
	extra_paren: () => 'Parentesi chiusa in più',
	missing_negated_term: () => "Manca il termine dopo '-'",
	missing_value: () => "Manca il valore dopo l'operatore",
	missing_exact_name: () => "Manca il nome dopo '!'",
	missing_expression: () => 'Espressione mancante',
	invalid_expression: () => 'Espressione non valida',
	too_deep: () => 'Troppe parentesi annidate',
	empty_value: () => 'Valore vuoto',
	unknown_key: (p) => `Chiave sconosciuta: ${p.key}`,
	unknown_key_suggestion: (p) => `Chiave sconosciuta: ${p.key}. Forse intendevi ${p.suggestion}?`,
	invalid_operator: (p) => `Operatore non valido per ${p.key}`,
	invalid_value: (p) => `Valore non valido per ${p.key}: "${p.value}"`,
	invalid_order: (p) => `Ordinamento non valido: ${p.value}. Valori: ${p.values}`,
	invalid_dir: (p) => `Direzione non valida: ${p.value}. Valori: ${p.values}`,
	invalid_unique: (p) => `Valore non valido per unique: ${p.value}. Valori: ${p.values}`,
	invalid_include: (p) => `Valore non valido per include: ${p.value}. Valori: ${p.values}`,
	unknown_is_value: (p) => `Valore sconosciuto per is: "${p.value}"`,
	regex_not_supported: (p) => `Regex non supportata per ${p.key}`,
	regex_too_long: (p) => `Regex troppo lunga (massimo ${p.max} caratteri)`,
	invalid_regex: () => 'Regex non valida'
};

/** Tutti i codici che la libreria può produrre. */
export const DIAGNOSTIC_CODES = Object.keys(ITALIAN) as DiagnosticCode[];

export function diagnostic<C extends DiagnosticCode>(code: C, params: ParamsByCode[C]): Diagnostic {
	return { code, params, message: ITALIAN[code](params) } as Diagnostic;
}
