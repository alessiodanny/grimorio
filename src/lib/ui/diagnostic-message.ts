import * as m from '#lib/paraglide/messages.js';
import type { Locale } from '#lib/paraglide/runtime.js';
import type { Diagnostic, DiagnosticCode, DiagnosticParams } from '#lib/query/diagnostics.ts';

type Render<C extends DiagnosticCode> = (
	params: DiagnosticParams<C>,
	options?: { locale?: Locale }
) => string;

/** Il messaggio `query_<code>` di ogni codice: manca un messaggio, e il controllo dei tipi fallisce. */
const MESSAGES: { [C in DiagnosticCode]: Render<C> } = {
	unclosed_string: m.query_unclosed_string,
	unclosed_regex: m.query_unclosed_regex,
	unclosed_paren: m.query_unclosed_paren,
	extra_paren: m.query_extra_paren,
	missing_negated_term: m.query_missing_negated_term,
	missing_value: m.query_missing_value,
	missing_exact_name: m.query_missing_exact_name,
	missing_expression: m.query_missing_expression,
	invalid_expression: m.query_invalid_expression,
	too_deep: m.query_too_deep,
	empty_value: m.query_empty_value,
	unknown_key: m.query_unknown_key,
	unknown_key_suggestion: m.query_unknown_key_suggestion,
	invalid_operator: m.query_invalid_operator,
	invalid_value: m.query_invalid_value,
	invalid_order: m.query_invalid_order,
	invalid_dir: m.query_invalid_dir,
	invalid_unique: m.query_invalid_unique,
	invalid_include: m.query_invalid_include,
	unknown_is_value: m.query_unknown_is_value,
	regex_not_supported: m.query_regex_not_supported,
	regex_too_long: m.query_regex_too_long,
	invalid_regex: m.query_invalid_regex
};

/**
 * Il testo di un errore o avviso della query nella lingua della pagina (o in `locale`).
 * L'interfaccia mostra sempre questo, mai `message` (il testo italiano per l'API).
 */
export function diagnosticMessage(d: Pick<Diagnostic, 'code' | 'params'>, locale?: Locale): string {
	const render = MESSAGES[d.code] as Render<typeof d.code>;
	return render(d.params as never, locale ? { locale } : undefined);
}
