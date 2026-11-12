import type { Handle } from '@sveltejs/kit/hooks';
import { isBot, sectionOf, type UsageCounter } from './counter.ts';

/**
 * Counts the page views (spec fase 11 §3): a successful GET of a page, as HTML or as the data of a
 * navigation in the browser. Bots count apart. Nothing about the request is kept but its section.
 */
export function createUsageHandle(counter: UsageCounter): Handle {
	return async ({ event, resolve }) => {
		const response = await resolve(event);
		if (event.request.method !== 'GET' || response.status >= 400) return response;
		const section = sectionOf(event.route.id);
		if (!section) return response;
		const page =
			event.isDataRequest || response.headers.get('content-type')?.startsWith('text/html');
		if (!page) return response;
		if (isBot(event.request.headers.get('user-agent'))) {
			counter.add('bots');
			return response;
		}
		counter.add(`page:${section}`);
		// a search from the bar: the results page with a query
		if (section === 'search' && event.url.searchParams.get('q')?.trim()) counter.add('search');
		return response;
	};
}
