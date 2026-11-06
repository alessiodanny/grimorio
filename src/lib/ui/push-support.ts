/**
 * Whether this browser can turn push on (spec fase 10 §7.3). Safari on iPhone and iPad gets push
 * only from the site added to the home screen: there the account explains how, instead of a button.
 */
export type PushSupport = 'ok' | 'ios-home' | 'unsupported';

export function pushSupport(env: {
	hasServiceWorker: boolean;
	hasPushManager: boolean;
	userAgent: string;
	standalone: boolean;
	/** `navigator.maxTouchPoints`: iPadOS says it is a Mac, but has touch. */
	touchPoints: number;
}): PushSupport {
	const ios =
		/iPhone|iPad|iPod/.test(env.userAgent) ||
		(/Macintosh/.test(env.userAgent) && env.touchPoints > 1);
	if (ios && !env.standalone) return 'ios-home';
	return env.hasServiceWorker && env.hasPushManager ? 'ok' : 'unsupported';
}

/** The same, read from the browser. */
export function browserPushSupport(): PushSupport {
	return pushSupport({
		hasServiceWorker: 'serviceWorker' in navigator,
		hasPushManager: 'PushManager' in window,
		userAgent: navigator.userAgent,
		standalone:
			window.matchMedia('(display-mode: standalone)').matches ||
			(navigator as { standalone?: boolean }).standalone === true,
		touchPoints: navigator.maxTouchPoints ?? 0
	});
}
