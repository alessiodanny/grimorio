/**
 * Tapping a push (spec fase 10 §7.2): the alert centre, reloaded in a window of the site already
 * open (a window left there since yesterday would show yesterday's list), else in a new one.
 */
interface SiteWindow {
	url: string;
	navigate(url: string): Promise<{ focus(): Promise<unknown> } | null>;
	focus(): Promise<unknown>;
}

export async function openAlerts(
	windows: readonly SiteWindow[],
	url: string,
	openWindow: (url: string) => Promise<unknown>
): Promise<unknown> {
	const target = windows.find((w) => w.url === url) ?? windows[0];
	if (!target) return openWindow(url);
	const moved = await target.navigate(url);
	return (moved ?? target).focus();
}
