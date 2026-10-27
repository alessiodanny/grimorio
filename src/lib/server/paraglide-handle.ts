import type { Handle } from '@sveltejs/kit/hooks';
import { getTextDirection } from '#lib/paraglide/runtime.js';
import { paraglideMiddleware } from '#lib/paraglide/server.js';

/**
 * Localizza la risposta (lingua dell'URL, `lang` e `dir` nell'HTML). `/` non ha prefisso di lingua: la
 * pagina lo reindirizza a /it o /en senza passare da Paraglide. `/api/*`, le sitemap e robots.txt sono esclusi
 * da `routeStrategies` (project.inlang/paraglide.config.ts): il middleware le lascia passare senza redirect.
 */
export const handleParaglide: Handle = ({ event, resolve }) => {
	if (event.url.pathname === '/') return resolve(event);
	return paraglideMiddleware(event.request, ({ request, locale }) => {
		return resolve(
			{ ...event, request },
			{
				transformPageChunk: ({ html }) =>
					html
						.replace('%paraglide.lang%', locale)
						.replace('%paraglide.dir%', getTextDirection(locale))
			}
		);
	});
};
