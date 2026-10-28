import { localizeHref } from '#lib/paraglide/runtime.js';

/**
 * `localizeHref` for `resolve()`: `resolve(localized('/sets'))`. SvelteKit types `resolve()` route by
 * route, and with more than 25 routes TypeScript can no longer match the union of all paths (`as Path`
 * stopped compiling when the deck API arrived). A localized path has no parameters left, which is all
 * `'/'` says: `resolve()` only adds the base path.
 */
export const localized = (href: string, options?: Parameters<typeof localizeHref>[1]) =>
	localizeHref(href, options) as '/';
