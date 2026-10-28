/**
 * Where to go after signing in (spec fase 4 §4.2): only paths of this site. A value that could leave
 * it (`//host`, `/\host`, a scheme, control characters) is dropped.
 */
import type { SiteLocale } from '#lib/ui/locale.ts';

const MAX_LENGTH = 500;

export function safeNext(raw: string | null | undefined): string | null {
	if (!raw || raw.length > MAX_LENGTH) return null;
	if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return null;
	// eslint-disable-next-line no-control-regex -- the point is to reject them
	if (/[\u0000-\u001f\u007f\\]/.test(raw)) return null;
	// last guard: resolved against a placeholder origin, it must stay there
	const base = 'http://next.invalid';
	try {
		if (new URL(raw, base).origin !== base) return null;
	} catch {
		return null;
	}
	return raw;
}

/** The language of a localized path (`/it/...`, `/en`), if any. */
export function localeOfPath(path: string | null): SiteLocale | null {
	const match = path ? /^\/(it|en)(?:[/?#]|$)/.exec(path) : null;
	return match ? (match[1] as SiteLocale) : null;
}
