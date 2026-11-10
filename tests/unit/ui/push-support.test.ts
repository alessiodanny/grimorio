import { describe, expect, it } from 'vitest';
import { pushSupport } from '#lib/ui/push-support.ts';

const IPHONE =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD_DESKTOP =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const ANDROID =
	'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';

const env = (over: Partial<Parameters<typeof pushSupport>[0]> = {}) => ({
	hasServiceWorker: true,
	hasPushManager: true,
	userAgent: ANDROID,
	standalone: false,
	touchPoints: 0,
	...over
});

describe('pushSupport (fase 10 §7.3)', () => {
	it('an iPhone outside the home screen gets the instructions; on the home screen, the button', () => {
		expect(pushSupport(env({ userAgent: IPHONE, hasPushManager: false }))).toBe('ios-home');
		expect(pushSupport(env({ userAgent: IPHONE, standalone: true }))).toBe('ok');
		// iPadOS says it is a Mac, but has touch
		expect(
			pushSupport(env({ userAgent: IPAD_DESKTOP, touchPoints: 5, hasPushManager: false }))
		).toBe('ios-home');
	});

	it('Android Chrome can; a browser without push cannot', () => {
		expect(pushSupport(env())).toBe('ok');
		expect(pushSupport(env({ hasPushManager: false }))).toBe('unsupported');
		expect(pushSupport(env({ hasServiceWorker: false }))).toBe('unsupported');
	});
});
