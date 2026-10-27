import type { Reroute } from '@sveltejs/kit/hooks';
import { routePath } from '#lib/routing.ts';

export const reroute: Reroute = (request) => routePath(request.url);
