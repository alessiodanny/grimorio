import { localizeHref } from '#lib/paraglide/runtime.js';

/**
 * `localizeHref` for `resolve()`: `resolve(localized('/sets'))`. SvelteKit types `resolve()` route by
 * route, and with more than 25 routes TypeScript can no longer match the union of all paths (`as Path`
 * stopped compiling when the deck API arrived). A localized path has no parameters left, which is all
 * `'/'` says: `resolve()` only adds the base path.
 */
export const localized = (href: string, options?: Parameters<typeof localizeHref>[1]) =>
	localizeHref(href, options) as '/';

/**
 * The address of a page (path and query) ready for `localized()`, with `[` and `]` percent-encoded: same
 * address, but `resolve()` reads `[name]` as a route parameter and throws. Browsers leave the brackets as
 * they are in a query (`?q=o:[bolt]`), and scanners ask for paths like `/[slug]`.
 */
export const pathOf = (url: { pathname: string; search: string }) =>
	(url.pathname + url.search).replaceAll('[', '%5B').replaceAll(']', '%5D');
