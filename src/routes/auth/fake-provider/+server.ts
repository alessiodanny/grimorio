import { error } from '@sveltejs/kit';
import { providersFor } from '#lib/server/auth/instance.ts';
import type { RequestHandler } from './$types';

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * The "provider" of the fake sign-in (`TAPPED_FAKE_OAUTH=1`, tests only): a bare form that sends back a
 * code `<id>:<name>`. Plain HTML: `/auth/*` is outside Paraglide, so the site layout has no language here.
 */
export const GET: RequestHandler = ({ url }) => {
	if (!providersFor(url.origin).has('fake')) error(404, 'Not found');
	const state = escape(url.searchParams.get('state') ?? '');
	const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Fake sign-in</title></head>
<body>
<form method="get" action="/auth/fake/callback">
<input type="hidden" name="state" value="${state}">
<label>Code (id:name) <input name="code" required value="tester:Tester"></label>
<button>Sign in</button>
</form>
</body>
</html>`;
	return new Response(html, {
		headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }
	});
};
