import { fail } from '@sveltejs/kit';
import { localeOfPath } from '#lib/server/auth/next.ts';
import { db } from '#lib/server/db/index.ts';
import {
	FEEDBACK_LIMITS,
	feedbackLimiter,
	isFeedbackKind,
	readFeedbackForm,
	safePage,
	saveFeedback
} from '#lib/server/feedback/repo.ts';
import type { Actions, PageServerLoad } from './$types';

/** Suggestions and reports (spec fase 8 §4): anyone, signed in or not. */
export const load: PageServerLoad = ({ url, locals }) => {
	const kind = url.searchParams.get('kind');
	return {
		fields: {
			kind: isFeedbackKind(kind) ? kind : 'idea',
			message: '',
			contact: '',
			page: safePage(url.searchParams.get('from')) ?? ''
		},
		signedIn: !!locals.user,
		limits: { message: FEEDBACK_LIMITS.message, contact: FEEDBACK_LIMITS.contact }
	};
};

export const actions: Actions = {
	default: async ({ request, locals, url, getClientAddress }) => {
		const form = await request.formData();
		const raw = (name: string) => {
			const value = form.get(name);
			return typeof value === 'string' ? value : '';
		};
		const fields = {
			kind: isFeedbackKind(raw('kind')) ? raw('kind') : 'idea',
			message: raw('message'),
			contact: raw('contact'),
			page: safePage(raw('page')) ?? ''
		};
		// the decoy field (§2): a person never sees it; a bot gets the thanks and nothing is stored
		if (raw('website')) return { sent: true as const, page: fields.page };
		const read = readFeedbackForm(form);
		if (!read.ok) return fail(400, { error: read.error, fields });
		const limit = feedbackLimiter.check(getClientAddress(), Date.now());
		if (!limit.ok) return fail(429, { error: 'limited' as const, fields });
		await saveFeedback(db, {
			...read.value,
			locale: localeOfPath(url.pathname) === 'it' ? 'it' : 'en',
			userId: locals.user?.id ?? null
		});
		return { sent: true as const, page: read.value.page ?? '' };
	}
};
